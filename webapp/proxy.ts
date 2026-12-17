import { NextResponse, type NextRequest } from "next/server";

const protectedPrefixes = ["/atlases", "/settings", "/api/v1/drafts", "/api/v1/exports"];
const demoAuth = process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_DEMO_AUTH_BYPASS === "true";

function isProtectedPath(pathname: string): boolean {
  return protectedPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function hasClerkSession(request: NextRequest): boolean {
  return request.cookies.has("__session") || request.cookies.has("__clerk_db_jwt");
}

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!isProtectedPath(pathname) || (demoAuth && !pathname.startsWith("/api/")) || hasClerkSession(request)) {
    return NextResponse.next();
  }

  const signIn = new URL("/sign-in", request.url);
  signIn.searchParams.set("redirect_url", `${pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(signIn);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
