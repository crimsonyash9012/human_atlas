"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAtlasStore } from "../lib/atlas-store";
import { registerQueryClient } from "../lib/query-client";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  useEffect(() => {
    registerQueryClient(queryClient);
  }, [queryClient]);

  // React Flow re-measures nodes whenever the canvas or a card resizes. Browsers report the
  // harmless "ResizeObserver loop" notice as a window error, which the dev overlay then shows as a
  // crash; swallow only that specific message.
  useEffect(() => {
    const ignoreResizeObserverLoop = (event: ErrorEvent) => {
      if (typeof event.message === "string" && event.message.includes("ResizeObserver loop")) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    };
    window.addEventListener("error", ignoreResizeObserverLoop, true);
    return () => window.removeEventListener("error", ignoreResizeObserverLoop, true);
  }, []);

  const theme = useAtlasStore((state) => state.theme);
  const highContrast = useAtlasStore((state) => state.highContrast);
  const reducedMotion = useAtlasStore((state) => state.reducedMotion);

  useEffect(() => {
    const root = document.documentElement;
    const resolvedTheme =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;
    root.dataset.theme = resolvedTheme;
    root.dataset.contrast = highContrast ? "high" : "normal";
    root.dataset.motion = reducedMotion ? "reduced" : "full";
  }, [theme, highContrast, reducedMotion]);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
