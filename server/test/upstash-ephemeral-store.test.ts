import assert from "node:assert/strict";
import test from "node:test";
import { UpstashEphemeralStore } from "../src/infrastructure/upstash-ephemeral-store.js";

test("UpstashEphemeralStore maps the port to Upstash commands", async () => {
  const calls: unknown[][] = [];
  const client = {
    async get(key: string) {
      calls.push(["get", key]);
      return "cached";
    },
    async set(key: string, value: unknown, options: unknown) {
      calls.push(["set", key, value, options]);
      return "OK" as const;
    },
    async del(...keys: string[]) {
      calls.push(["del", ...keys]);
      return 1;
    },
    async eval(script: string, keys: string[], args: string[]) {
      calls.push(["eval", script.includes("INCR"), keys, args]);
      return [2, 29] as [number, number];
    },
  };
  const store = new UpstashEphemeralStore(client);

  assert.equal(await store.get("atlas:key"), "cached");
  await store.set("atlas:key", "value", 30.9);
  await store.delete("atlas:key");
  assert.deepEqual(await store.increment("atlas:limit", 30.9), { value: 2, ttlSeconds: 29 });

  assert.deepEqual(calls, [
    ["get", "atlas:key"],
    ["set", "atlas:key", "value", { ex: 30 }],
    ["del", "atlas:key"],
    ["eval", true, ["atlas:limit"], ["30"]],
  ]);
});

test("UpstashEphemeralStore rejects missing credentials", () => {
  assert.throws(
    () => new UpstashEphemeralStore({ url: "", token: "" }),
    /UPSTASH_REDIS_REST_URL/,
  );
});
