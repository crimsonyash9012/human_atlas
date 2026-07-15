import { Redis } from "@upstash/redis";
import type { EphemeralStore } from "../application/ports.js";

type UpstashClient = Pick<Redis, "get" | "set" | "del" | "eval">;

const INCREMENT_WITH_EXPIRY = `
local value = redis.call("INCR", KEYS[1])
if value == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("TTL", KEYS[1])
return { value, ttl }
`;

export interface UpstashEphemeralStoreOptions {
  url: string;
  token: string;
}

/** Upstash REST-backed storage for short-lived, non-canonical application state. */
export class UpstashEphemeralStore implements EphemeralStore {
  private readonly client: UpstashClient;

  constructor(options: UpstashEphemeralStoreOptions);
  constructor(options: UpstashClient);
  constructor(options: UpstashEphemeralStoreOptions | UpstashClient) {
    if ("url" in options) {
      if (!options.url.trim() || !options.token.trim()) {
        throw new Error("Upstash requires UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.");
      }
      this.client = new Redis({ url: options.url, token: options.token });
      return;
    }
    this.client = options;
  }

  async get(key: string): Promise<string | null> {
    return this.client.get<string>(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, { ex: Math.max(1, Math.floor(ttlSeconds)) });
  }

  async delete(key: string): Promise<void> {
    await this.client.del(key);
  }

  async increment(key: string, ttlSeconds: number): Promise<{ value: number; ttlSeconds: number }> {
    const boundedTtl = Math.max(1, Math.floor(ttlSeconds));
    const result = await this.client.eval<[string], [number, number]>(
      INCREMENT_WITH_EXPIRY,
      [key],
      [String(boundedTtl)],
    );
    const value = Number(result[0]);
    const remaining = Number(result[1]);
    if (!Number.isFinite(value) || !Number.isFinite(remaining)) {
      throw new Error("Upstash returned an invalid rate-limit counter response.");
    }
    return { value, ttlSeconds: Math.max(1, Math.floor(remaining)) };
  }
}
