type ClientTokenGetter = () => Promise<string | null>;

let clientTokenGetter: ClientTokenGetter | null = null;

/** Registers the browser-side Clerk token getter (called from AppProviders). */
export function registerClientTokenGetter(getter: ClientTokenGetter): void {
  clientTokenGetter = getter;
}

/** Resolves a Clerk session JWT in the browser. */
export async function resolveAuthToken(): Promise<string | null> {
  return clientTokenGetter ? clientTokenGetter() : null;
}
