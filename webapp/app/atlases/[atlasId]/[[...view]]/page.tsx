import type { Metadata } from "next";
import { AtlasWorkspace } from "../../../../components/atlas-workspace";
import type { AtlasView } from "../../../../lib/types";
import { requireAuthUser } from "../../../chatgpt-auth";

export const metadata: Metadata = { title: "Atlas workspace" };
export const dynamic = "force-dynamic";

const validViews: AtlasView[] = ["overview", "focus"];

export default async function AtlasRoute({ params }: { params: Promise<{ atlasId: string; view?: string[] }> }) {
  const { atlasId, view } = await params;
  const requested = view?.[0] as AtlasView | undefined;
  const initialView = requested && validViews.includes(requested) ? requested : "overview";
  const returnTo = `/atlases/${encodeURIComponent(atlasId)}/${initialView}`;
  return <ProtectedAtlasRoute atlasId={atlasId} initialView={initialView} returnTo={returnTo} />;
}

async function ProtectedAtlasRoute({ atlasId, initialView, returnTo }: { atlasId: string; initialView: AtlasView; returnTo: string }) {
  await requireAuthUser(returnTo);
  return <AtlasWorkspace atlasId={atlasId} initialView={initialView} />;
}
