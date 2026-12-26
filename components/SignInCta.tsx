"use client";

import { SignInButton, useAuth } from "@clerk/nextjs";
import Link from "next/link";

export function SignInCta() {
  const { isSignedIn } = useAuth();
  if (isSignedIn) {
    return (
      <Link href="/tools" className="btn btn-primary">
        Open the tool board
      </Link>
    );
  }
  return (
    <SignInButton
      mode="modal"
      forceRedirectUrl="/tools"
      signUpForceRedirectUrl="/tools"
    >
      <button className="btn btn-primary">Sign in to lend or borrow</button>
    </SignInButton>
  );
}
