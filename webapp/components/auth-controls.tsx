"use client";

import { SignInButton, SignUpButton, UserButton, useAuth } from "@clerk/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { demoAuthBypass as demoAuth } from "../lib/demo-auth";

const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) && !demoAuth;

function LandingAuthControlsWithClerk() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <>
        <Link className="text-link" href="/sign-in">
          Sign in
        </Link>
        <Link className="button button--small button--ink" href="/sign-up">
          Start a private atlas
        </Link>
      </>
    );
  }

  return <LandingAuthControlsClerk />;
}

function LandingAuthControlsClerk() {
  const { isSignedIn, isLoaded } = useAuth();
  if (!isLoaded) return null;

  if (isSignedIn) {
    return (
      <>
        <Link className="text-link" href="/atlases">
          Your atlases
        </Link>
        <UserButton />
      </>
    );
  }

  return (
    <>
      <SignInButton mode="modal">
        <button type="button" className="text-link">
          Sign in
        </button>
      </SignInButton>
      <SignUpButton mode="modal">
        <button type="button" className="button button--small button--ink">
          Start a private atlas
        </button>
      </SignUpButton>
    </>
  );
}

export function LandingAuthControls() {
  if (!hasClerk) {
    if (demoAuth) {
      return (
        <>
          <Link className="text-link" href="/atlases">Explore demo</Link>
          <Link className="button button--small button--ink" href="/atlases/new">New atlas</Link>
        </>
      );
    }
    return (
      <>
        <Link className="text-link" href="/sign-in">
          Sign in
        </Link>
        <Link className="button button--small button--ink" href="/sign-up">
          Start a private atlas
        </Link>
      </>
    );
  }

  return <LandingAuthControlsWithClerk />;
}

function DashboardUserButton() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;
  return <UserButton />;
}

export function DashboardAuthControls() {
  if (!hasClerk) return null;
  return <DashboardUserButton />;
}
