import { createPublicKey, verify as verifySignature, type JsonWebKey as NodeJsonWebKey, type KeyObject } from "node:crypto";
import type { IdentityProvider } from "../application/ports.js";
import { DomainError } from "../domain/errors.js";
import type { IdentityContext } from "../domain/types.js";

export interface VerifiedClerkSubject {
  subject: string;
  sessionId: string | null;
  organizationId: string | null;
  organizationRole: string | null;
  organizationPermissions: string[];
}

export type ClerkIdentityResolver = (subject: VerifiedClerkSubject) => Promise<IdentityContext>;

export interface ClerkIdentityProviderOptions {
  secretKey: string;
  jwtKey?: string | null;
  issuer: string;
  audience?: string[];
  authorizedParties: string[];
  resolveIdentity: ClerkIdentityResolver;
  fetch?: typeof fetch;
  now?: () => number;
}

interface JwtParts {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Buffer;
}

/** Verifies Clerk session JWTs and maps provider IDs through a canonical identity resolver. */
export class ClerkIdentityProvider implements IdentityProvider {
  private readonly secretKey: string;
  private readonly staticKey: KeyObject | null;
  private readonly issuer: string;
  private readonly audience: string[];
  private readonly authorizedParties: Set<string>;
  private readonly resolveIdentity: ClerkIdentityResolver;
  private readonly request: typeof fetch;
  private readonly now: () => number;
  private cachedKeys = new Map<string, KeyObject>();
  private keysExpireAt = 0;

  constructor(options: ClerkIdentityProviderOptions) {
    if (!options.secretKey.trim()) throw new Error("CLERK_SECRET_KEY is required.");
    if (!options.issuer.startsWith("https://")) throw new Error("CLERK_ISSUER must use HTTPS.");
    if (options.authorizedParties.length === 0) throw new Error("CLERK_AUTHORIZED_PARTIES is required.");
    this.secretKey = options.secretKey;
    this.staticKey = options.jwtKey ? createPublicKey(options.jwtKey) : null;
    this.issuer = options.issuer.replace(/\/$/u, "");
    this.audience = [...new Set(options.audience ?? [])];
    this.authorizedParties = new Set(options.authorizedParties);
    this.resolveIdentity = options.resolveIdentity;
    this.request = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
  }

  async authenticate(headers: Record<string, string | string[] | undefined>): Promise<IdentityContext> {
    const token = sessionToken(headers);
    if (!token) {
      console.error("[ClerkAuthError] Token is missing or malformed in request headers.");
      throw authRequired();
    }
    let payload: Record<string, unknown>;
    try {
      payload = await this.verifyToken(token);
    } catch (error) {
      console.error("[ClerkAuthError]", error);
      throw authRequired();
    }
    if (payload.act !== undefined) {
      throw new DomainError({ statusCode: 403, code: "IMPERSONATION_NOT_ALLOWED", message: "Impersonated sessions are not permitted for this API." });
    }
    const subject = stringClaim(payload.sub);
    if (!subject) throw authRequired();
    const organization = recordClaim(payload.o);
    const resolved = await this.resolveIdentity({
      subject,
      sessionId: stringClaim(payload.sid),
      organizationId: stringClaim(payload.org_id) ?? stringClaim(organization?.id),
      organizationRole: stringClaim(payload.org_role) ?? stringClaim(organization?.rol),
      organizationPermissions: stringArrayClaim(payload.org_permissions ?? organization?.per),
    });
    if (!resolved.user_id || !resolved.workspace_id || !Array.isArray(resolved.roles) || !Array.isArray(resolved.entitlements)) {
      throw new Error("The Clerk identity resolver returned an invalid internal identity.");
    }
    return resolved;
  }

  async checkHealth(): Promise<void> {
    if (this.staticKey) return;
    await this.loadKeys(false);
  }

  private async verifyToken(token: string): Promise<Record<string, unknown>> {
    if (token.length > 16_384) throw new Error("Session token is too large.");
    const jwt = parseJwt(token);
    if (jwt.header.alg !== "RS256" || (jwt.header.typ !== undefined && jwt.header.typ !== "JWT")) {
      throw new Error("Unsupported Clerk JWT algorithm.");
    }
    const key = this.staticKey ?? await this.keyFor(stringClaim(jwt.header.kid));
    if (!verifySignature("RSA-SHA256", Buffer.from(jwt.signingInput), key, jwt.signature)) {
      throw new Error("Invalid Clerk JWT signature.");
    }
    this.validateClaims(jwt.payload);
    return jwt.payload;
  }

  private validateClaims(payload: Record<string, unknown>): void {
    const nowSeconds = Math.floor(this.now() / 1000);
    const skew = 60;
    const expiresAt = numberClaim(payload.exp);
    const issuedAt = numberClaim(payload.iat);
    const notBefore = numberClaim(payload.nbf);
    if (expiresAt === null || issuedAt === null || expiresAt < nowSeconds - skew || issuedAt > nowSeconds + skew) {
      throw new Error("Clerk session token is expired or malformed.");
    }
    if (notBefore !== null && notBefore > nowSeconds + skew) throw new Error("Clerk session token is not active.");
    if (stringClaim(payload.iss)?.replace(/\/$/u, "") !== this.issuer) throw new Error("Unexpected Clerk token issuer.");
    const authorizedParty = stringClaim(payload.azp);
    if (!authorizedParty || !this.authorizedParties.has(authorizedParty)) throw new Error("Unexpected Clerk authorized party.");
    if (this.audience.length > 0) {
      const actualAudience = typeof payload.aud === "string" ? [payload.aud] : stringArrayClaim(payload.aud);
      if (!this.audience.some((expected) => actualAudience.includes(expected))) throw new Error("Unexpected Clerk token audience.");
    }
  }

  private async keyFor(kid: string | null): Promise<KeyObject> {
    if (!kid) throw new Error("Clerk JWT key ID is missing.");
    await this.loadKeys(false);
    let key = this.cachedKeys.get(kid);
    if (!key) {
      await this.loadKeys(true);
      key = this.cachedKeys.get(kid);
    }
    if (!key) throw new Error("Clerk JWT signing key is unknown.");
    return key;
  }

  private async loadKeys(force: boolean): Promise<void> {
    const now = this.now();
    if (!force && this.cachedKeys.size > 0 && this.keysExpireAt > now) return;
    const response = await this.request("https://api.clerk.com/v1/jwks", {
      headers: { authorization: `Bearer ${this.secretKey}`, accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`Clerk JWKS request failed with status ${response.status}.`);
    const body = await response.json() as unknown;
    if (!isRecord(body) || !Array.isArray(body.keys)) throw new Error("Clerk returned an invalid JWKS response.");
    const keys = new Map<string, KeyObject>();
    for (const candidate of body.keys) {
      if (!isRecord(candidate) || candidate.kty !== "RSA") continue;
      const kid = stringClaim(candidate.kid);
      if (!kid) continue;
      keys.set(kid, createPublicKey({ key: candidate as NodeJsonWebKey, format: "jwk" }));
    }
    if (keys.size === 0) throw new Error("Clerk returned no usable JWT signing keys.");
    this.cachedKeys = keys;
    this.keysExpireAt = now + 300_000;
  }
}

function sessionToken(headers: Record<string, string | string[] | undefined>): string | null {
  const authorization = firstHeader(headers.authorization);
  if (authorization) {
    const match = /^Bearer ([A-Za-z0-9_=-]+\.[A-Za-z0-9_=-]+\.[A-Za-z0-9_=-]+)$/u.exec(authorization.trim());
    if (!match) throw authRequired();
    return match[1] ?? null;
  }
  const cookies = firstHeader(headers.cookie);
  if (!cookies) return null;
  for (const part of cookies.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== "__session") continue;
    const value = part.slice(separator + 1).trim();
    return value || null;
  }
  return null;
}

function parseJwt(token: string): JwtParts {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) throw new Error("Malformed JWT.");
  const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string];
  const header = parseJsonRecord(Buffer.from(encodedHeader, "base64url").toString("utf8"));
  const payload = parseJsonRecord(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  return {
    header,
    payload,
    signingInput: `${encodedHeader}.${encodedPayload}`,
    signature: Buffer.from(encodedSignature, "base64url"),
  };
}

function parseJsonRecord(value: string): Record<string, unknown> {
  const parsed = JSON.parse(value) as unknown;
  if (!isRecord(parsed)) throw new Error("JWT section is not an object.");
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordClaim(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function stringClaim(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function stringArrayClaim(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
}

function numberClaim(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

function firstHeader(value: string | string[] | undefined): string | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function authRequired(): DomainError {
  return new DomainError({ statusCode: 401, code: "AUTH_REQUIRED", message: "A valid authenticated session is required." });
}
