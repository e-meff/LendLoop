// Database side of the endpoints n8n calls (see http.ts).
import { v } from "convex/values";
import {
  internalMutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { MAX_CLOCK_SKEW_MS } from "./lib/hmac";
import { serverToday } from "./lib/today";

/**
 * Stores a nonce, or returns false if it was used before. It runs in the same
 * transaction as the work it protects: if the work fails, the nonce is released.
 */
async function consumeNonce(ctx: MutationCtx, nonce: string) {
  const used = await ctx.db
    .query("usedNonces")
    .withIndex("by_nonce", (q) => q.eq("nonce", nonce))
    .first();
  if (used !== null) return false;
  await ctx.db.insert("usedNonces", { nonce });
  return true;
}

/**
 * Lists overdue loans that still need today's reminder and creates one event
 * row per loan and day. Calling it again returns only the unfinished ones.
 */
export const claimOverdue = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    if (!(await consumeNonce(ctx, args.nonce))) return "replay" as const;
    const today = serverToday();
    const overdue = await ctx.db
      .query("loans")
      .withIndex("by_status_and_endDate", (q) =>
        q.eq("status", "approved").lt("endDate", today),
      )
      .take(200);

    const reminders = [];
    for (const loan of overdue) {
      const key = `overdue:${loan._id}:${today}`;
      const event = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();
      if (event?.status === "sent") continue;
      if (event === null) {
        await ctx.db.insert("automationEvents", {
          loanId: loan._id,
          type: "overdue_reminder",
          key,
          status: "pending",
          attempts: 0,
          updatedAt: Date.now(),
        });
      }
      const borrower = await ctx.db.get("users", loan.borrowerId);
      const tool = await ctx.db.get("tools", loan.toolId);
      reminders.push({
        reminderKey: key,
        borrowerName: borrower?.name ?? "Neighbor",
        toolName: tool?.name ?? "a tool",
        dueDate: loan.endDate,
      });
    }
    return { reminders };
  },
});

/** Idempotent: once a reminder is "sent", later write-backs change nothing. */
export const recordReminder = internalMutation({
  args: {
    nonce: v.string(),
    reminderKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!(await consumeNonce(ctx, args.nonce))) return "replay" as const;
    const event = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("key", args.reminderKey))
      .unique();
    // Only reminders we handed out ourselves can be updated.
    if (event === null || event.type !== "overdue_reminder") {
      return "not_found" as const;
    }
    if (event.status === "sent") return { duplicate: true, status: event.status };
    await ctx.db.patch("automationEvents", event._id, {
      status: args.status,
      error: args.error?.slice(0, 300),
      attempts: event.attempts + 1,
      updatedAt: Date.now(),
    });
    return { duplicate: false, status: args.status };
  },
});

export const recordWorkflowError = internalMutation({
  args: {
    nonce: v.string(),
    executionId: v.string(),
    workflowName: v.string(),
    nodeName: v.string(),
    message: v.string(),
  },
  handler: async (ctx, { nonce, ...error }) => {
    if (!(await consumeNonce(ctx, nonce))) return "replay" as const;
    const existing = await ctx.db
      .query("workflowErrors")
      .withIndex("by_execution", (q) => q.eq("executionId", error.executionId))
      .first();
    if (existing !== null) return { duplicate: true };
    await ctx.db.insert("workflowErrors", {
      ...error,
      message: error.message.slice(0, 300),
    });
    return { duplicate: false };
  },
});

export const listWorkflowErrors = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("workflowErrors").order("desc").take(20);
  },
});

/**
 * Run by crons.ts. A timestamp may be up to 5 minutes in the future, so a
 * request can stay valid for 10 minutes after we first see its nonce.
 */
export const deleteOldNonces = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("usedNonces")
      .withIndex("by_creation_time", (q) =>
        q.lt("_creationTime", Date.now() - 2 * MAX_CLOCK_SKEW_MS),
      )
      .take(1000);
    for (const row of old) await ctx.db.delete("usedNonces", row._id);
    return null;
  },
});
