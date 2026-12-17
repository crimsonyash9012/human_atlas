/**
 * Demo sign-in bypass, set explicitly with NEXT_PUBLIC_DEMO_AUTH_BYPASS=true.
 *
 * Use it only when the API also runs with ADAPTER_MODE=demo: that API serves
 * every request as one shared demo user and never checks Clerk sessions, so a
 * Clerk sign-in screen in front of it would protect nothing. When it is on,
 * the whole web app runs without Clerk (no sign-in pages, no redirects), even
 * if a Clerk key is also configured. Leave it unset for real accounts.
 */
export const demoAuthBypass = process.env.NEXT_PUBLIC_DEMO_AUTH_BYPASS === "true";
