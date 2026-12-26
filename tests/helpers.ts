/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob([
  "../convex/**/*.{ts,js}",
  "!../convex/**/*.d.ts",
]);

export const TODAY = "2026-03-10";
export const drill = {
  name: "Cordless drill",
  category: "power tools" as const,
  condition: "good" as const,
  description: "18V with two batteries",
};

/** A backend with a lender, two borrowers and an admin. "Now" is noon on TODAY. */
export async function setup() {
  vi.useFakeTimers();
  vi.stubEnv("APP_TIMEZONE", "UTC");
  setToday(TODAY);
  const t = convexTest(schema, modules);
  const signIn = async (name: string) => {
    const client = t.withIdentity({
      name,
      issuer: "https://clerk.test",
      subject: name,
    });
    await client.mutation(api.users.ensureCurrent, {});
    return client;
  };
  const lender = await signIn("Lena");
  const borrower = await signIn("Ben");
  const other = await signIn("Olga");
  const admin = await signIn("Ada");
  await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const ada = users.find((user) => user.name === "Ada")!;
    await ctx.db.patch("users", ada._id, { role: "admin" });
  });
  return { t, lender, borrower, other, admin };
}

export type Backend = Awaited<ReturnType<typeof setup>>;
export type Client = Backend["lender"];

export function setToday(day: string) {
  vi.setSystemTime(new Date(`${day}T12:00:00Z`));
}

export const addTool = (client: Client) =>
  client.mutation(api.tools.create, drill);

export const requestTool = (
  client: Client,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
) => client.mutation(api.loans.request, { toolId, startDate, endDate });

/** Creates a tool with one approved loan. */
export async function approvedLoan(
  { lender, borrower }: Backend,
  startDate = "2026-03-10",
  endDate = "2026-03-12",
) {
  const toolId = await addTool(lender);
  const loanId = await requestTool(borrower, toolId, startDate, endDate);
  await lender.mutation(api.loans.approve, { loanId });
  return { toolId, loanId };
}

export const loanStatus = (t: Backend["t"], loanId: Id<"loans">) =>
  t.run(async (ctx) => (await ctx.db.get("loans", loanId))?.status);
