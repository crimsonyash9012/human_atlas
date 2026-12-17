import { env } from "cloudflare:workers";

export type AtlasRuntime = {
  DB: D1Database;
  ATLAS_FILES: R2Bucket;
};

export function getAtlasRuntime(): AtlasRuntime {
  const runtime = env as unknown as Partial<AtlasRuntime>;
  if (!runtime.DB || !runtime.ATLAS_FILES) {
    throw new Error("Atlas storage bindings are unavailable");
  }
  return runtime as AtlasRuntime;
}

export async function ownerKeyForEmail(email: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email.trim().toLowerCase()));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
