import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

interface CipherEnvelope {
  version: 1;
  algorithm: "A256GCM";
  key_id: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface ApplicationCipherOptions {
  currentKeyId: string;
  currentKey: Uint8Array;
  previousKeys?: Record<string, Uint8Array>;
}

/**
 * Application-layer authenticated encryption for sensitive persisted payloads.
 *
 * The key identifier is stored with each envelope so deployments can decrypt
 * old data while a background rotation rewrites it under the current key.
 * Key material itself must come from a workload secret manager or KMS-backed
 * injection and is never written to logs or storage.
 */
export class ApplicationCipher {
  private readonly currentKeyId: string;
  private readonly keys: Map<string, Buffer>;

  constructor(options: ApplicationCipherOptions) {
    const currentKey = validateKey(options.currentKey);
    if (!/^[A-Za-z0-9._-]{1,80}$/u.test(options.currentKeyId)) {
      throw new Error("DATA_ENCRYPTION_KEY_ID must be 1-80 URL-safe characters.");
    }
    this.currentKeyId = options.currentKeyId;
    this.keys = new Map([[options.currentKeyId, currentKey]]);
    for (const [keyId, key] of Object.entries(options.previousKeys ?? {})) {
      if (!/^[A-Za-z0-9._-]{1,80}$/u.test(keyId)) throw new Error("A previous encryption key ID is invalid.");
      this.keys.set(keyId, validateKey(key));
    }
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): ApplicationCipher {
    const encoded = env.DATA_ENCRYPTION_KEY?.trim();
    if (!encoded) throw new Error("DATA_ENCRYPTION_KEY is required for encrypted production storage.");
    const currentKeyId = env.DATA_ENCRYPTION_KEY_ID?.trim() || "primary-v1";
    const previousKeys: Record<string, Uint8Array> = {};
    const previous = env.DATA_ENCRYPTION_PREVIOUS_KEYS?.trim();
    if (previous) {
      for (const entry of previous.split(",")) {
        const separator = entry.indexOf(":");
        if (separator <= 0) throw new Error("DATA_ENCRYPTION_PREVIOUS_KEYS must use key-id:base64 entries.");
        const keyId = entry.slice(0, separator).trim();
        const keyValue = entry.slice(separator + 1).trim();
        previousKeys[keyId] = decodeBase64Key(keyValue);
      }
    }
    return new ApplicationCipher({
      currentKeyId,
      currentKey: decodeBase64Key(encoded),
      previousKeys,
    });
  }

  encrypt(plaintext: Uint8Array, context: string): Uint8Array {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.keys.get(this.currentKeyId)!, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(context, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const envelope: CipherEnvelope = {
      version: 1,
      algorithm: "A256GCM",
      key_id: this.currentKeyId,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
    return Buffer.from(JSON.stringify(envelope), "utf8");
  }

  decrypt(encrypted: Uint8Array, context: string): Uint8Array {
    const envelope = parseEnvelope(encrypted);
    const key = this.keys.get(envelope.key_id);
    if (!key) throw new Error(`No decryption key is configured for key ID ${envelope.key_id}.`);
    const iv = Buffer.from(envelope.iv, "base64");
    const tag = Buffer.from(envelope.tag, "base64");
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error("The encrypted payload envelope is malformed.");
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64")),
      decipher.final(),
    ]);
  }
}

function decodeBase64Key(value: string): Buffer {
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) throw new Error("Encryption keys must be standard base64.");
  return validateKey(Buffer.from(value, "base64"));
}

function validateKey(value: Uint8Array): Buffer {
  const key = Buffer.from(value);
  if (key.length !== 32) throw new Error("Application encryption keys must decode to exactly 32 bytes.");
  return key;
}

function parseEnvelope(value: Uint8Array): CipherEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value).toString("utf8"));
  } catch {
    throw new Error("The encrypted payload envelope is not valid JSON.");
  }
  if (!isRecord(parsed) || parsed.version !== 1 || parsed.algorithm !== "A256GCM" ||
      typeof parsed.key_id !== "string" || typeof parsed.iv !== "string" ||
      typeof parsed.tag !== "string" || typeof parsed.ciphertext !== "string") {
    throw new Error("The encrypted payload envelope is malformed.");
  }
  return parsed as unknown as CipherEnvelope;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
