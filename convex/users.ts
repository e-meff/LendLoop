import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser, requireAdmin } from "./lib/auth";

/** Called after sign-in. Creates the user row, always with the plain "user" role. */
export const ensureCurrent = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) throw new ConvexError("You must be signed in.");
    const user = await getCurrentUser(ctx);
    if (user === null) {
      await ctx.db.insert("users", {
        tokenIdentifier: identity.tokenIdentifier,
        name: identity.name ?? "Neighbor",
        role: "user",
        trustedLender: false,
      });
    } else if (identity.name && identity.name !== user.name) {
      await ctx.db.patch("users", user._id, { name: identity.name });
    }
    return null;
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    return user && { name: user.name, role: user.role };
  },
});

export const listForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(200);
    return users.map((user) => ({
      _id: user._id,
      name: user.name,
      role: user.role,
      trustedLender: user.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    if ((await ctx.db.get("users", args.userId)) === null) {
      throw new ConvexError("User not found.");
    }
    await ctx.db.patch("users", args.userId, { trustedLender: args.trusted });
    return null;
  },
});

/**
 * Internal: browsers cannot call this. Only someone with deployment access can:
 *   npx convex run users:setRole '{"userId":"...","role":"admin"}'
 */
export const setRole = internalMutation({
  args: {
    userId: v.id("users"),
    role: v.union(v.literal("user"), v.literal("admin")),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch("users", args.userId, { role: args.role });
    return null;
  },
});
