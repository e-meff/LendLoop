"use client";

import { ConvexError } from "convex/values";
import { useState } from "react";

/** Runs a mutation, tracks "busy", and keeps the error message to show. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      // Backend rules throw ConvexError with a message meant for the user.
      setError(
        e instanceof ConvexError
          ? String(e.data)
          : "Something went wrong. Please try again.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, submit };
}
