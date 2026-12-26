import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { assertBookableRange, rangesOverlap } from "./lib/dates";
import { applyAction, assertNoConflict, loadForAction } from "./lib/loans";
import { serverToday } from "./lib/today";
import { queueNotification } from "./notifications";

const MAX_LOANS = 200;

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    const today = serverToday();
    const range = { startDate, endDate };
    assertBookableRange(range, today);

    const tool = await ctx.db.get("tools", toolId);
    if (tool === null || tool.removed) throw new ConvexError("Tool not found.");
    if (tool.ownerId === user._id) {
      throw new ConvexError("You cannot borrow your own tool.");
    }
    await assertNoConflict(ctx, toolId, range, today);

    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_and_status", (q) =>
        q.eq("toolId", toolId).eq("status", "pending"),
      )
      .collect();
    if (
      pending.some((l) => l.borrowerId === user._id && rangesOverlap(l, range))
    ) {
      throw new ConvexError("You already requested this tool for these dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      ...range,
      status: "pending",
    });
    await queueNotification(ctx, loanId, "request_created");
    return loanId;
  },
});

/**
 * Convex mutations are serializable transactions. If two overlapping requests
 * are approved at once, one commits and the other re-runs, sees the first
 * approval in assertNoConflict, and fails.
 */
export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await loadForAction(ctx, user, args.loanId, "approve");
    const today = serverToday();
    if (loan.endDate < today) {
      throw new ConvexError("These dates have already passed.");
    }
    await assertNoConflict(ctx, loan.toolId, loan, today);
    await applyAction(ctx, loan, "approve");
    return null;
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await loadForAction(ctx, user, args.loanId, "decline");
    await applyAction(ctx, loan, "decline");
    return null;
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await loadForAction(ctx, user, args.loanId, "cancel");
    await applyAction(ctx, loan, "cancel");
    return null;
  },
});

/** Only the owner can confirm a return, so a borrower cannot silence reminders. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await loadForAction(ctx, user, args.loanId, "return");
    await applyAction(ctx, loan, "return");
    return null;
  },
});

async function userName(ctx: QueryCtx, userId: Id<"users">) {
  return (await ctx.db.get("users", userId))?.name ?? "Unknown";
}

/** The fields every loan list shares. Callers add only the names their viewer needs. */
async function toLoanView(ctx: QueryCtx, loan: Doc<"loans">) {
  const tool = await ctx.db.get("tools", loan.toolId);
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
    .order("desc")
    .take(3);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Unknown",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    activity: events.map((event) => ({
      _id: event._id,
      type: event.type,
      status: event.status,
      updatedAt: event.updatedAt,
    })),
  };
}

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(MAX_LOANS);
    return await Promise.all(
      loans.map(async (loan) => ({
        ...(await toLoanView(ctx, loan)),
        ownerName: await userName(ctx, loan.ownerId),
      })),
    );
  },
});

export const listIncoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(MAX_LOANS);
    return await Promise.all(
      loans.map(async (loan) => ({
        ...(await toLoanView(ctx, loan)),
        borrowerName: await userName(ctx, loan.borrowerId),
      })),
    );
  },
});

export const listAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(MAX_LOANS);
    return await Promise.all(
      loans.map(async (loan) => ({
        ...(await toLoanView(ctx, loan)),
        ownerName: await userName(ctx, loan.ownerId),
        borrowerName: await userName(ctx, loan.borrowerId),
      })),
    );
  },
});
