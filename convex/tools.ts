import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireUser } from "./lib/auth";
import { rangesOverlap } from "./lib/dates";
import { applyAction, approvedLoans, blockedRange } from "./lib/loans";
import { categoryValidator, conditionValidator } from "./schema";

const MAX_TOOLS = 200;

const toolFields = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

function cleanFields<T extends { name: string; description: string }>(
  fields: T,
): T {
  const name = fields.name.trim();
  const description = fields.description.trim();
  if (name.length < 1 || name.length > 80) {
    throw new ConvexError("The name must be 1 to 80 characters.");
  }
  if (description.length > 500) {
    throw new ConvexError("The description must be at most 500 characters.");
  }
  return { ...fields, name, description };
}

async function getActiveTool(ctx: QueryCtx, toolId: Id<"tools">) {
  const tool = await ctx.db.get("tools", toolId);
  if (tool === null || tool.removed) throw new ConvexError("Tool not found.");
  return tool;
}

/** `today` comes from the viewer. It only affects display, never a booking decision. */
async function withAvailability(
  ctx: QueryCtx,
  tool: Doc<"tools">,
  today: string,
) {
  const booked = (await approvedLoans(ctx, tool._id)).map((loan) =>
    blockedRange(loan, today),
  );
  const available = !booked.some((range) =>
    rangesOverlap(range, { startDate: today, endDate: today }),
  );
  return { booked, available };
}

/** Public. Returns name and category only: no ids, no owner, no description. */
export const listPublic = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_removed_and_category", (q) => q.eq("removed", false))
      .take(MAX_TOOLS);
    const result: { name: string; category: Doc<"tools">["category"] }[] = [];
    for (const tool of tools) {
      const { available } = await withAvailability(ctx, tool, args.today);
      if (available) result.push({ name: tool.name, category: tool.category });
    }
    return result;
  },
});

export const list = query({
  args: { today: v.string(), category: v.optional(categoryValidator) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { category } = args;
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_removed_and_category", (q) =>
        category === undefined
          ? q.eq("removed", false)
          : q.eq("removed", false).eq("category", category),
      )
      .take(MAX_TOOLS);
    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get("users", tool.ownerId);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          ownerName: owner?.name ?? "Unknown",
          trustedLender: owner?.trustedLender ?? false,
          isMine: tool.ownerId === user._id,
          ...(await withAvailability(ctx, tool, args.today)),
        };
      }),
    );
  },
});

export const listMine = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner_and_removed", (q) =>
        q.eq("ownerId", user._id).eq("removed", false),
      )
      .take(MAX_TOOLS);
    return await Promise.all(
      tools.map(async (tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        ...(await withAvailability(ctx, tool, args.today)),
      })),
    );
  },
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ...cleanFields(args),
      ownerId: user._id,
      removed: false,
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const user = await requireUser(ctx);
    const tool = await getActiveTool(ctx, toolId);
    // Admins may remove listings but not rewrite them.
    if (tool.ownerId !== user._id) {
      throw new ConvexError("You can only edit your own tools.");
    }
    await ctx.db.patch("tools", toolId, cleanFields(fields));
    return null;
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await getActiveTool(ctx, args.toolId);
    const isOwner = tool.ownerId === user._id;
    if (!isOwner && user.role !== "admin") {
      throw new ConvexError("You can only delete your own tools.");
    }
    // An admin can always take a listing down. The loan itself is kept, so the
    // owner can still mark it returned and reminders continue.
    const hasActiveLoan = (await approvedLoans(ctx, tool._id)).length > 0;
    if (hasActiveLoan && user.role !== "admin") {
      throw new ConvexError(
        "This tool has an active loan. Mark it returned before deleting.",
      );
    }
    await declinePending(ctx, tool._id);
    await ctx.db.patch("tools", tool._id, { removed: true });
    return null;
  },
});

async function declinePending(ctx: MutationCtx, toolId: Id<"tools">) {
  const pending = await ctx.db
    .query("loans")
    .withIndex("by_tool_and_status", (q) =>
      q.eq("toolId", toolId).eq("status", "pending"),
    )
    .collect();
  for (const loan of pending) await applyAction(ctx, loan, "decline");
}
