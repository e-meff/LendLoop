// Convex -> n8n: tell n8n when a request is created or changes status.
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { signedHeaders } from "./lib/hmac";
import type { automationTypeValidator } from "./schema";

type RequestEvent = Exclude<
  Infer<typeof automationTypeValidator>,
  "overdue_reminder"
>;

/** Wait before attempts 2, 3 and 4. After that the event is marked failed. */
const RETRY_DELAYS_MS = [10_000, 60_000, 5 * 60_000];

/**
 * Records the event and schedules delivery. Both are part of the caller's
 * transaction: if the status change rolls back, nothing is sent.
 */
export async function queueNotification(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  type: RequestEvent,
) {
  const eventId = await ctx.db.insert("automationEvents", {
    loanId,
    type,
    key: `${type}:${loanId}`, // each status is reached at most once per loan
    status: "pending",
    attempts: 0,
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
}

/** Exactly what n8n receives. No user ids, emails, descriptions or roles. */
export const getPayload = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get("automationEvents", args.eventId);
    if (event === null || event.status === "sent") return null;
    const loan = await ctx.db.get("loans", event.loanId);
    if (loan === null) return null;
    const tool = await ctx.db.get("tools", loan.toolId);
    // The owner hears about new and cancelled requests, the borrower about the rest.
    const toOwner =
      event.type === "request_created" || event.type === "request_cancelled";
    const recipient = await ctx.db.get(
      "users",
      toOwner ? loan.ownerId : loan.borrowerId,
    );
    return {
      eventKey: event.key,
      event: event.type,
      recipientName: recipient?.name ?? "Neighbor",
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const payload = await ctx.runQuery(internal.notifications.getPayload, {
      eventId,
    });
    if (payload === null) return null;

    let error: string | undefined;
    try {
      const url = process.env.N8N_WEBHOOK_URL;
      const secret = process.env.CONVEX_TO_N8N_SECRET;
      if (!url || !secret) {
        throw new Error("N8N_WEBHOOK_URL or CONVEX_TO_N8N_SECRET is not set");
      }
      const body = JSON.stringify(payload);
      const response = await fetch(url, {
        method: "POST",
        headers: await signedHeaders(secret, body), // new timestamp and nonce per attempt
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) error = `n8n responded with ${response.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await ctx.runMutation(internal.notifications.recordAttempt, {
      eventId,
      error,
    });
    return null;
  },
});

export const recordAttempt = internalMutation({
  args: { eventId: v.id("automationEvents"), error: v.optional(v.string()) },
  handler: async (ctx, { eventId, error }) => {
    const event = await ctx.db.get("automationEvents", eventId);
    if (event === null || event.status === "sent") return null;
    const attempts = event.attempts + 1;
    const retryDelay = RETRY_DELAYS_MS[attempts - 1];
    const willRetry = error !== undefined && retryDelay !== undefined;
    await ctx.db.patch("automationEvents", eventId, {
      attempts,
      error,
      updatedAt: Date.now(),
      status: error === undefined ? "sent" : willRetry ? "pending" : "failed",
    });
    if (willRetry) {
      await ctx.scheduler.runAfter(retryDelay, internal.notifications.deliver, {
        eventId,
      });
    }
    return null;
  },
});
