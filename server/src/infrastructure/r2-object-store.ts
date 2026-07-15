import { createHash, createHmac } from "node:crypto";
import type { ObjectStore } from "../application/ports.js";

export interface R2ObjectStoreOptions {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  keyPrefix: string;
  fetch?: typeof fetch;
  now?: () => Date;
}

/**
 * Minimal Cloudflare R2 S3 adapter with AWS Signature V4 authentication.
 * Callers must pass application-encrypted bytes for sensitive source material.
 */
export class R2ObjectStore implements ObjectStore {
  private readonly endpoint: URL;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly keyPrefix: string;
  private readonly request: typeof fetch;
  private readonly now: () => Date;

  constructor(options: R2ObjectStoreOptions) {
    if (!/^[a-z0-9]{8,64}$/u.test(options.accountId)) throw new Error("R2_ACCOUNT_ID is invalid.");
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u.test(options.bucket)) throw new Error("R2_BUCKET is invalid.");
    if (!options.accessKeyId.trim() || !options.secretAccessKey.trim()) throw new Error("R2 credentials are required.");
    this.endpoint = new URL(`https://${options.accountId}.r2.cloudflarestorage.com`);
    this.bucket = options.bucket;
    this.accessKeyId = options.accessKeyId;
    this.secretAccessKey = options.secretAccessKey;
    this.keyPrefix = normalizePrefix(options.keyPrefix);
    this.request = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  async put(key: string, body: Uint8Array, contentType: string): Promise<void> {
    if (!contentType.trim() || /[\r\n]/u.test(contentType)) throw new Error("Object content type is invalid.");
    await this.execute("PUT", key, body, contentType);
  }

  async get(key: string): Promise<Uint8Array | null> {
    const response = await this.execute("GET", key);
    if (response.status === 404) return null;
    return new Uint8Array(await response.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    await this.execute("DELETE", key);
  }

  async checkHealth(): Promise<void> {
    await this.execute("HEAD", null);
  }

  private async execute(method: "GET" | "PUT" | "DELETE" | "HEAD", key: string | null, body?: Uint8Array, contentType?: string): Promise<Response> {
    const objectKey = key === null ? null : `${this.keyPrefix}${normalizeKey(key)}`;
    const canonicalPath = objectKey === null
      ? `/${encodeRfc3986(this.bucket)}`
      : `/${encodeRfc3986(this.bucket)}/${objectKey.split("/").map(encodeRfc3986).join("/")}`;
    const url = new URL(canonicalPath, this.endpoint);
    const timestamp = this.now();
    const amzDate = timestamp.toISOString().replace(/[:-]|\.\d{3}/gu, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256(body ?? new Uint8Array());
    const signed = new Map<string, string>([
      ["host", url.host],
      ["x-amz-content-sha256", payloadHash],
      ["x-amz-date", amzDate],
    ]);
    if (contentType) signed.set("content-type", contentType.trim());
    const signedHeaderNames = [...signed.keys()].sort();
    const canonicalHeaders = `${signedHeaderNames.map((name) => `${name}:${normalizeHeaderValue(signed.get(name)!)}`).join("\n")}\n`;
    const signedHeaders = signedHeaderNames.join(";");
    const canonicalRequest = [method, canonicalPath, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
    const scope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
    const signature = createHmac("sha256", signingKey(this.secretAccessKey, dateStamp))
      .update(stringToSign)
      .digest("hex");
    const headers = new Headers(Object.fromEntries(signed));
    headers.set("authorization", `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`);

    const response = await this.request(url, {
      method,
      headers,
      body: body === undefined ? undefined : Buffer.from(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok || (method === "GET" && response.status === 404)) return response;
    throw new Error(`R2 ${method} request failed with status ${response.status}.`);
  }
}

function normalizePrefix(value: string): string {
  const trimmed = value.trim().replace(/^\/+|\/+$/gu, "");
  if (!trimmed) throw new Error("R2_KEY_PREFIX is required.");
  return `${normalizeKey(trimmed)}/`;
}

function normalizeKey(value: string): string {
  const trimmed = value.trim().replace(/^\/+|\/+$/gu, "");
  const parts = trimmed.split("/");
  if (!trimmed || trimmed.length > 1_024 || parts.some((part) => !part || part === "." || part === ".." || /[\u0000-\u001f\u007f]/u.test(part))) {
    throw new Error("Object key is invalid.");
  }
  return parts.join("/");
}

function normalizeHeaderValue(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/gu, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function signingKey(secret: string, dateStamp: string): Buffer {
  const dateKey = createHmac("sha256", `AWS4${secret}`).update(dateStamp).digest();
  const regionKey = createHmac("sha256", dateKey).update("auto").digest();
  const serviceKey = createHmac("sha256", regionKey).update("s3").digest();
  return createHmac("sha256", serviceKey).update("aws4_request").digest();
}
