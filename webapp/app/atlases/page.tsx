import type { Metadata } from "next";
import { DashboardPage } from "../../components/dashboard-page";
import { requireAuthUser } from "../chatgpt-auth";

export const metadata: Metadata = { title: "Your atlases" };
export const dynamic = "force-dynamic";

export default async function AtlasesPage() {
  await requireAuthUser("/atlases");
  return <DashboardPage />;
}
