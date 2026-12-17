import type { Metadata } from "next";
import { SettingsPage } from "../../../components/settings-page";
import { requireAuthUser } from "../../chatgpt-auth";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsRoute({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section } = await params;
  const activeSection = section?.[0];
  const returnTo = activeSection ? `/settings/${encodeURIComponent(activeSection)}` : "/settings";
  return <ProtectedSettingsRoute section={activeSection} returnTo={returnTo} />;
}

async function ProtectedSettingsRoute({ section, returnTo }: { section?: string; returnTo: string }) {
  await requireAuthUser(returnTo);
  return <SettingsPage section={section} />;
}
