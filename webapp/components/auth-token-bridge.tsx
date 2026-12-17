"use client";

import { useAuth } from "@clerk/react";
import { useEffect, useState } from "react";
import { registerClientTokenGetter } from "../lib/auth-token";

export function AuthTokenBridge({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return children;
  }

  return <AuthTokenBridgeActive>{children}</AuthTokenBridgeActive>;
}

function AuthTokenBridgeActive({ children }: { children: React.ReactNode }) {
  const { getToken, isLoaded } = useAuth();

  useEffect(() => {
    if (!isLoaded) return;
    registerClientTokenGetter(() => getToken());
  }, [getToken, isLoaded]);

  return children;
}
