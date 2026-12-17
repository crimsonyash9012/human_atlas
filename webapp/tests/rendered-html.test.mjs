import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

test("ships the finished Human Atlas landing experience", async () => {
  const [landing, layout] = await Promise.all([
    readFile(new URL("../components/landing-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(landing, /Tell your story\. See what&rsquo;s underneath\./i);
  assert.match(landing, /You control the map/i);
  assert.match(landing, /AI suggestions are not facts/i);
  assert.match(landing, /Fictional sample/i);
  assert.match(layout, /Human Atlas — Make sense of a complicated story/i);
  assert.match(layout, /ClerkRoot/);
  assert.doesNotMatch(`${landing}\n${layout}`, /codex-preview|react-loading-skeleton|Your site is taking shape/i);
  await access(new URL("../dist/server/index.js", import.meta.url));
});

test("declares a credential-safe health contract", async () => {
  const health = await readFile(new URL("../app/api/v1/health/route.ts", import.meta.url), "utf8");
  assert.match(health, /status: "ok"/);
  assert.match(health, /mode: "deterministic-demo"/);
  assert.match(health, /groq: "disabled_without_key"/);
  assert.match(health, /r2: "bound"/);
  assert.doesNotMatch(health, /API_KEY\s*[:=]\s*["'][^"']+/i);
});

test("removes starter artifacts and declares durable storage bindings", async () => {
  const [page, layout, packageJson, hosting, files] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../.openai/hosting.json", import.meta.url), "utf8"),
    readdir(new URL("../app/_sites-preview/", import.meta.url)),
  ]);

  assert.deepEqual(files, []);
  assert.match(page, /LandingPage/);
  assert.match(layout, /Human Atlas/);
  assert.match(layout, /og\.png/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton|site-creator-vinext-starter/);
  const hostingConfig = JSON.parse(hosting);
  assert.equal(hostingConfig.d1, "DB");
  assert.equal(hostingConfig.r2, "ATLAS_FILES");
  assert.equal(typeof hostingConfig.project_id, "string");
  assert.ok(hostingConfig.project_id.length > 0);
  await access(new URL("../public/og.png", import.meta.url));
  await access(new URL("../drizzle/0000_overjoyed_rachel_grey.sql", import.meta.url));
  await assert.rejects(access(new URL("public/_sites-preview", templateRoot)));
});

test("protects private pages and owner-scoped APIs with Clerk identity", async () => {
  const [atlases, capture, workspace, settings, drafts, exports, runtime, proxy] = await Promise.all([
    readFile(new URL("../app/atlases/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/atlases/new/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/atlases/[atlasId]/[[...view]]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/settings/[[...section]]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/v1/drafts/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/v1/exports/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../proxy.ts", import.meta.url), "utf8"),
  ]);

  for (const page of [atlases, capture, workspace, settings]) {
    assert.match(page, /requireAuthUser/);
    assert.match(page, /dynamic = "force-dynamic"/);
  }
  assert.match(proxy, /\/atlases/);
  assert.match(proxy, /__session/);
  for (const route of [drafts, exports]) {
    assert.match(route, /getAuthenticatedUser/);
    assert.match(route, /AUTHENTICATION_REQUIRED/);
    assert.match(route, /status: 401/);
    assert.doesNotMatch(route, /ensureAtlasTables/);
  }
  assert.doesNotMatch(exports, /fictional-demo/);
  assert.doesNotMatch(runtime, /CREATE TABLE|CREATE INDEX/);
});

test("keeps demo mode explicit and preserves real atlas and draft identities", async () => {
  const [apiClient, dashboard, workspace, capture] = await Promise.all([
    readFile(new URL("../lib/api-client.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/dashboard-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/atlas-workspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/new-atlas-page.tsx", import.meta.url), "utf8"),
  ]);

  assert.equal(apiClient.match(/return demoAtlases/g)?.length, 1);
  assert.match(apiClient, /if \(!configuredApiBase\) return demoAtlases/);
  assert.match(apiClient, /resolveAuthToken/);
  assert.match(apiClient, /authorization.*Bearer/);
  assert.match(dashboard, /encodeURIComponent\(atlas\.id\)/);
  assert.match(dashboard, /No demo data was substituted/);
  assert.match(workspace, /encodeURIComponent\(atlasId\)/);
  assert.match(capture, /draftId: savedDraftId\.current/);
  assert.match(capture, /createAtlas/);
  assert.match(capture, /router\.push\(`\/atlases\/\$\{encodeURIComponent\(result\.graph\.id\)\}\/overview`\)/);
  assert.doesNotMatch(capture, /work-boundaries\/overview/);
  assert.match(capture, /request\?\.abort\(\)/);
});
