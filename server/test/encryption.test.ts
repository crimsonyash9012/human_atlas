import assert from "node:assert/strict";
import test from "node:test";
import { ApplicationCipher } from "../src/infrastructure/encryption.js";
import { EncryptedObjectStore } from "../src/infrastructure/encrypted-object-store.js";
import { InMemoryObjectStore } from "../src/infrastructure/demo-adapters.js";

const primary = Buffer.alloc(32, 7);
const previous = Buffer.alloc(32, 3);

test("ApplicationCipher round-trips data and binds it to its context", () => {
  const cipher = new ApplicationCipher({ currentKeyId: "primary", currentKey: primary });
  const plaintext = Buffer.from("sensitive narrative", "utf8");
  const encrypted = cipher.encrypt(plaintext, "workspace:a:story:1");

  assert.notDeepEqual(encrypted, plaintext);
  assert.equal(Buffer.from(cipher.decrypt(encrypted, "workspace:a:story:1")).toString("utf8"), "sensitive narrative");
  assert.throws(() => cipher.decrypt(encrypted, "workspace:b:story:1"));
});

test("ApplicationCipher supports key rotation while rejecting unknown keys", () => {
  const oldCipher = new ApplicationCipher({ currentKeyId: "old", currentKey: previous });
  const encrypted = oldCipher.encrypt(Buffer.from("retained"), "object:1");
  const rotated = new ApplicationCipher({
    currentKeyId: "new",
    currentKey: primary,
    previousKeys: { old: previous },
  });

  assert.equal(Buffer.from(rotated.decrypt(encrypted, "object:1")).toString(), "retained");
  assert.throws(() => new ApplicationCipher({ currentKeyId: "new", currentKey: primary }).decrypt(encrypted, "object:1"));
});

test("ApplicationCipher rejects incorrectly sized configuration keys", () => {
  assert.throws(
    () => ApplicationCipher.fromEnv({ DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }),
    /32 bytes/u,
  );
});

test("EncryptedObjectStore never writes plaintext to its provider", async () => {
  const inner = new InMemoryObjectStore();
  const cipher = new ApplicationCipher({ currentKeyId: "primary", currentKey: primary });
  const store = new EncryptedObjectStore(inner, cipher);
  const key = "workspaces/w1/stories/s1/revisions/1.enc";

  await store.put(key, Buffer.from("private exact source"), "text/plain");
  const providerBytes = await inner.get(key);
  assert.ok(providerBytes);
  assert.doesNotMatch(Buffer.from(providerBytes).toString("utf8"), /private exact source/u);
  assert.equal(Buffer.from((await store.get(key))!).toString("utf8"), "private exact source");
});
