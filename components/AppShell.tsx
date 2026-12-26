"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { api } from "@/convex/_generated/api";

const links = [
  { href: "/tools", label: "All tools" },
  { href: "/listings", label: "My listings" },
  { href: "/requests", label: "My requests" },
  { href: "/incoming", label: "Incoming requests" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isAuthenticated } = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");

  // First sign-in: create our own user row for this Clerk user.
  useEffect(() => {
    if (isAuthenticated) void ensureCurrent();
  }, [isAuthenticated, ensureCurrent]);

  const visibleLinks =
    me?.role === "admin" ? [...links, { href: "/admin", label: "Admin" }] : links;

  return (
    <>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
          <Link href="/" className="text-lg font-bold">
            LendLoop
          </Link>
          <nav className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm">
            {visibleLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={pathname === link.href ? "page" : undefined}
                className="text-stone-600 hover:text-stone-900 aria-[current=page]:font-semibold aria-[current=page]:text-emerald-800"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <UserButton />
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">
        {/* Pages query as soon as they render, so wait until the user row exists. */}
        {me ? children : <p className="text-stone-600">Loading…</p>}
      </main>
    </>
  );
}
