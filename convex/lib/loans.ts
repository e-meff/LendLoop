import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { queueNotification } from "../notifications";
import { type DateRange, rangesOverlap } from "./dates";

/** The loan state machine: who may do what, and from which status. */
const TRANSITIONS = {
  approve: { actor: "owner", from: "pending", to: "approved" },
  decline: { actor: "owner", from: "pending", to: "declined" },
  cancel: { actor: "borrower", from: "pending", to: "cancelled" },
  return: { actor: "owner", from: "approved", to: "returned" },
} as const;

export type LoanAction = keyof typeof TRANSITIONS;

/** Loads a loan and checks that `user` may perform `action` on it right now. */
export async function loadForAction(
  ctx: MutationCtx,
  user: Doc<"users">,
  loanId: Id<"loans">,
  action: LoanAction,
): Promise<Doc<"loans">> {
  const { actor, from } = TRANSITIONS[action];
  const loan = await ctx.db.get("loans", loanId);
  const actorId = actor === "owner" ? loan?.ownerId : loan?.borrowerId;
  // Same message for "missing" and "not yours", so ids cannot be probed.
  if (!loan || actorId !== user._id) {
    throw new ConvexError("Request not found.");
  }
  if (loan.status !== from) {
    throw new ConvexError(`This request is already ${loan.status}.`);
  }
  return loan;
}

/** Changes the status and queues the notification in the same transaction. */
export async function applyAction(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  action: LoanAction,
) {
  const status = TRANSITIONS[action].to;
  await ctx.db.patch("loans", loan._id, {
    status,
    ...(status === "returned" ? { returnedAt: Date.now() } : {}),
  });
  await queueNotification(ctx, loan._id, `request_${status}`);
}

/** Approved means booked or out on loan; it ends only when marked returned. */
export async function approvedLoans(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_and_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .collect();
}

/** An overdue loan still blocks the tool today, even though its end date has passed. */
export function blockedRange(loan: DateRange, today: string): DateRange {
  return {
    startDate: loan.startDate,
    endDate: loan.endDate < today ? today : loan.endDate,
  };
}

export async function assertNoConflict(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  range: DateRange,
  today: string,
) {
  const booked = await approvedLoans(ctx, toolId);
  if (booked.some((loan) => rangesOverlap(range, blockedRange(loan, today)))) {
    throw new ConvexError("The tool is already booked for some of these dates.");
  }
}
