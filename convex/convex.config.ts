import { defineApp } from "convex/server";
import { v } from "convex/values";

// Declared variables are typed as `env.NAME`, and a deploy fails if a required
// one is missing. Set them with: npm run convex:env
export default defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    N8N_WEBHOOK_URL: v.string(),
    CONVEX_TO_N8N_SECRET: v.string(),
    N8N_TO_CONVEX_SECRET: v.string(),
    APP_TIMEZONE: v.string(),
  },
});
