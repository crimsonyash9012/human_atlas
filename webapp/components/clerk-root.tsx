"use client";

import { ClerkProvider } from "@clerk/react";
import { AuthTokenBridge } from "./auth-token-bridge";

const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

export function ClerkRoot({ children }: { children: React.ReactNode }) {
  if (!publishableKey) {
    return children;
  }

  return (
    <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
      <AuthTokenBridge>{children}</AuthTokenBridge>
    </ClerkProvider>
  );
}
