import vinext from "vinext";
import { defineConfig } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { sites } from "./build/sites-vite-plugin";

// Local dev uses Miniflare's simulated storage under these placeholder names.
const LOCAL_D1_DATABASE_ID = "00000000-0000-4000-8000-000000000000";
const LOCAL_R2_BUCKET = "site-creator-r2";

// For deploys, draft and export storage (D1 + R2) is optional. Without these
// variables the Worker deploys with no storage bindings and the editor keeps
// drafts in the browser session ("Held in this session").
const workerName = process.env.ATLAS_WORKER_NAME?.trim() || "human-atlas";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

function bindingConfig(isDevServer: boolean) {
  const d1DatabaseId =
    process.env.ATLAS_D1_DATABASE_ID?.trim() ||
    (isDevServer ? LOCAL_D1_DATABASE_ID : undefined);
  const r2BucketName =
    process.env.ATLAS_R2_BUCKET?.trim() ||
    (isDevServer ? LOCAL_R2_BUCKET : undefined);
  return {
    name: workerName,
    main: "./worker/index.ts",
    compatibility_flags: ["nodejs_compat"],
    d1_databases:
      d1 && d1DatabaseId
        ? [
            {
              binding: d1,
              database_name: "human-atlas-d1",
              database_id: d1DatabaseId,
            },
          ]
        : [],
    r2_buckets:
      r2 && r2BucketName
        ? [
            {
              binding: r2,
              bucket_name: r2BucketName,
            },
          ]
        : [],
  };
}

export default defineConfig(async ({ command }) => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    optimizeDeps: {
      exclude: ["@clerk/react", "@clerk/backend", "@clerk/shared"],
    },
    plugins: [
      vinext(),
      sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: bindingConfig(command === "serve"),
      }),
    ],
  };
});
