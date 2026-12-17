import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export type AuthenticatedUser = {
  displayName: string;
  email: string;
  fullName: string | null;
};

const SIGN_IN_PATH = "/sign-in";

function sessionTokenFromCookies(cookieStore: Awaited<ReturnType<typeof cookies>>): string | null {
  return cookieStore.get("__session")?.value ?? cookieStore.get("__clerk_db_jwt")?.value ?? null;
}

export async function getAuthenticatedUser(): Promise<AuthenticatedUser | null> {
  const token = sessionTokenFromCookies(await cookies());
  if (!token) return null;

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return null;

  try {
    const { createClerkClient, verifyToken } = await import("@clerk/backend");
    const payload = await verifyToken(token, { secretKey });
    if (!payload.sub) return null;

    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(payload.sub);
    const email = user.primaryEmailAddress?.emailAddress;
    if (!email) return null;

    return {
      displayName: user.fullName ?? email,
      email,
      fullName: user.fullName,
    };
  } catch {
    return null;
  }
}

export async function requireAuthUser(returnTo: string): Promise<AuthenticatedUser> {
  if (process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_DEMO_AUTH_BYPASS === "true") {
    return { displayName: "Demo visitor", email: "demo@local.invalid", fullName: null };
  }
  const user = await getAuthenticatedUser();
  if (user) return user;

  redirect(signInPath(returnTo));
}

export function signInPath(returnTo: string): string {
  const safeReturnTo = safeRelativeReturnPath(returnTo);
  return `${SIGN_IN_PATH}?redirect_url=${encodeURIComponent(safeReturnTo)}`;
}

function safeRelativeReturnPath(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//")) return "/";

  let url: URL;
  try {
    url = new URL(value, "https://app.local");
  } catch {
    return "/";
  }
  if (url.origin !== "https://app.local") return "/";
  if (isReservedAuthPath(url.pathname)) return "/";

  return `${url.pathname}${url.search}${url.hash}`;
}

function isReservedAuthPath(pathname: string): boolean {
  return pathname === SIGN_IN_PATH || pathname === "/sign-up";
}
