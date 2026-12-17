import { getAuthenticatedUser } from "../../../chatgpt-auth";
import { getAtlasRuntime, ownerKeyForEmail } from "../../../../db/runtime";

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return Response.json(
      { code: "AUTHENTICATION_REQUIRED", message: "Sign in before saving a private draft.", retryable: false },
      { status: 401 },
    );
  }

  let payload: { title?: string; content?: string; draftId?: string };
  try {
    payload = (await request.json()) as { title?: string; content?: string; draftId?: string };
  } catch {
    return Response.json({ code: "INVALID_DRAFT", message: "Draft content must be valid JSON.", retryable: false }, { status: 400 });
  }

  const content = payload.content ?? "";
  if (!content.trim() || content.length > 60_000) {
    return Response.json({ code: "INVALID_DRAFT", message: "Draft content is required and must be at most 60,000 characters.", retryable: false }, { status: 400 });
  }

  const ownerKey = await ownerKeyForEmail(user.email);
  const id = payload.draftId?.match(/^[a-zA-Z0-9_-]{1,80}$/u)?.[0] ?? crypto.randomUUID();
  const objectKey = `drafts/${ownerKey}/${id}.txt`;
  const now = Date.now();

  try {
    const { DB, ATLAS_FILES } = getAtlasRuntime();
    await ATLAS_FILES.put(objectKey, content, {
      httpMetadata: { contentType: "text/plain; charset=utf-8" },
      customMetadata: { ownerKey, draftId: id },
    });
    await DB.prepare(`INSERT INTO atlas_drafts (id, owner_key, title, object_key, word_count, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET title = excluded.title, object_key = excluded.object_key, word_count = excluded.word_count, updated_at = excluded.updated_at
      WHERE owner_key = excluded.owner_key`)
      .bind(id, ownerKey, (payload.title?.trim() || "Untitled atlas").slice(0, 200), objectKey, content.trim().split(/\s+/u).length, now)
      .run();
    return Response.json({ saved: true, draft_id: id, updated_at: now });
  } catch {
    return Response.json({
      saved: false,
      draft_id: id,
      updated_at: now,
      message: "Draft storage is unavailable. Your editor content is held in this browser session.",
    });
  }
}
