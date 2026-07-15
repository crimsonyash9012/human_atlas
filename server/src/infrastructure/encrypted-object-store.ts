import type { ObjectStore } from "../application/ports.js";
import { ApplicationCipher } from "./encryption.js";

/** Encrypts every object before it reaches provider storage. */
export class EncryptedObjectStore implements ObjectStore {
  constructor(
    private readonly inner: ObjectStore,
    private readonly cipher: ApplicationCipher,
  ) {}

  async put(key: string, body: Uint8Array, _contentType: string): Promise<void> {
    const encrypted = this.cipher.encrypt(body, objectContext(key));
    await this.inner.put(key, encrypted, "application/octet-stream");
  }

  async get(key: string): Promise<Uint8Array | null> {
    const encrypted = await this.inner.get(key);
    return encrypted === null ? null : this.cipher.decrypt(encrypted, objectContext(key));
  }

  async delete(key: string): Promise<void> {
    await this.inner.delete(key);
  }

  async checkHealth(): Promise<void> {
    const candidate = this.inner as ObjectStore & { checkHealth?: () => Promise<void> };
    if (candidate.checkHealth) await candidate.checkHealth();
  }
}

function objectContext(key: string): string {
  if (!key || key.length > 1_024) throw new Error("Object key is invalid.");
  return `human-atlas:object:${key}:v1`;
}
