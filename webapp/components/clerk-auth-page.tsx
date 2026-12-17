"use client";

import { SignIn, SignUp } from "@clerk/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { demoAuthBypass } from "../lib/demo-auth";

const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) && !demoAuthBypass;

function ClerkNotConfigured({ mode }: { mode: "sign-in" | "sign-up" }) {
  if (demoAuthBypass) {
    return (
      <main className="auth-page">
        <div className="auth-page__notice">
          <h1>No sign-in needed</h1>
          <p>This is a shared demo, so there are no accounts. Everyone sees the same atlases; avoid real personal stories.</p>
          <Link className="text-link" href="/atlases">
            Go to your atlases
          </Link>
        </div>
      </main>
    );
  }
  return (
    <main className="auth-page">
      <div className="auth-page__notice">
        <h1>{mode === "sign-in" ? "Sign in unavailable" : "Sign up unavailable"}</h1>
        <p>
          Add <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> and <code>CLERK_SECRET_KEY</code> to{" "}
          <code>webapp/.env.local</code>, then restart the dev server.
        </p>
        <Link className="text-link" href="/">
          Back home
        </Link>
      </div>
    </main>
  );
}

function ClientOnlyClerkUi({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return <main className="auth-page" aria-busy="true" />;
  }

  return <main className="auth-page">{children}</main>;
}

export function ClerkSignInPage() {
  if (!hasClerk) return <ClerkNotConfigured mode="sign-in" />;

  return (
    <ClientOnlyClerkUi>
      <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" />
    </ClientOnlyClerkUi>
  );
}

export function ClerkSignUpPage() {
  if (!hasClerk) return <ClerkNotConfigured mode="sign-up" />;

  return (
    <ClientOnlyClerkUi>
      <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
    </ClientOnlyClerkUi>
  );
}
