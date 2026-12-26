import { auth } from "@clerk/nextjs/server";
import { AppShell } from "@/components/AppShell";

/** Every page in this group needs a session. The data itself is protected in Convex. */
export default async function SignedInLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await auth.protect();
  return <AppShell>{children}</AppShell>;
}
