import type { Metadata } from "next";
import { headers } from "next/headers";
import { ClerkRoot } from "../components/clerk-root";
import "./globals.css";
import { AppProviders } from "./providers";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = new URL(`${protocol}://${host}`);
  const socialImage = new URL("/og.png", origin).toString();
  return {
    metadataBase: origin,
    title: {
      default: "Human Atlas — Make sense of a complicated story",
      template: "%s · Human Atlas",
    },
    description:
      "A private, evidence-aware map for understanding the events, feelings, needs, beliefs, and questions inside a complicated life story.",
    icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
    openGraph: {
      title: "Human Atlas — Make sense of a complicated story",
      description: "You control the map. AI suggestions are possibilities, not facts.",
      type: "website",
      images: [{ url: socialImage, width: 1200, height: 630, alt: "Human Atlas evidence-aware graph workspace" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Human Atlas",
      description: "A serious thinking instrument for personal stories.",
      images: [socialImage],
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ClerkRoot>
          <AppProviders>{children}</AppProviders>
        </ClerkRoot>
      </body>
    </html>
  );
}
