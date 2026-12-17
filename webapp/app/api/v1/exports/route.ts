import { getAuthenticatedUser } from "../../../chatgpt-auth";
import { getAtlasRuntime, ownerKeyForEmail } from "../../../../db/runtime";

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return Response.json(
      { code: "AUTHENTICATION_REQUIRED", message: "Sign in before exporting private atlas data.", retryable: false },
      { status: 401 },
    );
  }

  try {
    const payload = (await request.json()) as { scope?: string; format?: string; redactSources?: boolean; redactNames?: boolean };
    const ownerKey = await ownerKeyForEmail(user.email);
    const { DB, ATLAS_FILES } = getAtlasRuntime();
    const id = crypto.randomUUID();
    const objectKey = `exports/${ownerKey}/${id}.json`;
    const now = Date.now();
    const exportManifest = {
      schema_version: "human-atlas-export.demo.v1",
      export_id: id,
      atlas_id: "work-boundaries-fictional",
      fictional_demo: true,
      scope: payload.scope ?? "Current view",
      format: payload.format ?? "Structured JSON",
      redactions: { source_excerpts: payload.redactSources !== false, person_labels: payload.redactNames === true },
      notice: "AI possibilities are not facts. This export is a fictional product demonstration.",
      created_at: new Date(now).toISOString(),
    };
    await ATLAS_FILES.put(objectKey, JSON.stringify(exportManifest, null, 2), { httpMetadata: { contentType: "application/json" } });
    await DB.prepare("INSERT INTO atlas_exports (id, owner_key, object_key, format, scope, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, ownerKey, objectKey, exportManifest.format, exportManifest.scope, "ready", now)
      .run();
    return Response.json({ export_id: id, status: "ready", expires_in_seconds: 900 }, { status: 201 });
  } catch {
    return Response.json({ code: "EXPORT_FAILED", message: "The export could not be prepared.", retryable: true }, { status: 503 });
  }
}
