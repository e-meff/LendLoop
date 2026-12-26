import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const categoryValidator = v.union(
  v.literal("power tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("other"),
);

export const conditionValidator = v.union(
  v.literal("like new"),
  v.literal("good"),
  v.literal("fair"),
);

export const loanStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export const automationTypeValidator = v.union(
  v.literal("request_created"),
  v.literal("request_approved"),
  v.literal("request_declined"),
  v.literal("request_cancelled"),
  v.literal("request_returned"),
  v.literal("overdue_reminder"),
);

export default defineSchema({
  // One row per person. We keep no email: nothing in the app needs it.
  users: defineTable({
    tokenIdentifier: v.string(), // stable "issuer|subject" id from Clerk's JWT
    name: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    // Soft delete, so past loans can still show the tool's name.
    removed: v.boolean(),
  })
    .index("by_removed_and_category", ["removed", "category"])
    .index("by_owner_and_removed", ["ownerId", "removed"]),

  // A borrow request that becomes a loan once approved.
  // Dates are inclusive calendar days stored as "YYYY-MM-DD".
  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_and_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_and_endDate", ["status", "endDate"]),

  // One row per notification or reminder. `key` is the idempotency key.
  automationEvents: defineTable({
    loanId: v.id("loans"),
    type: automationTypeValidator,
    key: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    updatedAt: v.number(),
    error: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"]),

  // Failed n8n executions, reported by the n8n error workflow.
  workflowErrors: defineTable({
    executionId: v.string(),
    workflowName: v.string(),
    nodeName: v.string(),
    message: v.string(),
  }).index("by_execution", ["executionId"]),

  // Nonces of signed requests we already accepted (replay protection).
  usedNonces: defineTable({ nonce: v.string() }).index("by_nonce", ["nonce"]),
});
