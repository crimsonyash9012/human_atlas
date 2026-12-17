import type { Metadata } from "next";
import { NewAtlasPage } from "../../../components/new-atlas-page";
import { requireAuthUser } from "../../chatgpt-auth";

export const metadata: Metadata = { title: "Add a story" };
export const dynamic = "force-dynamic";

export default async function NewAtlas() {
  await requireAuthUser("/atlases/new");
  return <NewAtlasPage />;
}
