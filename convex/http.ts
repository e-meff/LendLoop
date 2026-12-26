// n8n -> Convex. Every route is POST and must carry a valid HMAC signature.
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { type ActionCtx, httpAction } from "./_generated/server";
import { verifySignature } from "./lib/hmac";

type Body = Record<string, unknown>;
type Outcome = "replay" | "not_found" | "bad_request" | object;

const json = (status: number, data: object) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

/** Verifies the raw body first, then parses it and runs the handler. */
function signedRoute(
  handler: (ctx: ActionCtx, nonce: string, body: Body) => Promise<Outcome>,
) {
  return httpAction(async (ctx, request) => {
    const secret = process.env.N8N_TO_CONVEX_SECRET;
    if (!secret) {
      console.error("N8N_TO_CONVEX_SECRET is not set");
      return json(500, { error: "server not configured" });
    }
    const rawBody = await request.text();
    const check = await verifySignature(secret, request.headers, rawBody);
    if (!check.ok) return json(401, { error: check.reason });

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    if (typeof body !== "object" || body === null) {
      return json(400, { error: "invalid body" });
    }

    const outcome = await handler(ctx, check.nonce, body as Body);
    if (outcome === "replay") return json(409, { error: "replayed request" });
    if (outcome === "not_found") return json(404, { error: "not found" });
    if (outcome === "bad_request") return json(400, { error: "invalid body" });
    return json(200, outcome as object);
  });
}

const http = httpRouter();

http.route({
  path: "/n8n/overdue-loans",
  method: "POST",
  handler: signedRoute(
    async (ctx, nonce) =>
      await ctx.runMutation(internal.automation.claimOverdue, { nonce }),
  ),
});

http.route({
  path: "/n8n/reminder-result",
  method: "POST",
  handler: signedRoute(async (ctx, nonce, body) => {
    const { reminderKey, status, error } = body;
    if (
      typeof reminderKey !== "string" ||
      (status !== "sent" && status !== "failed")
    ) {
      return "bad_request";
    }
    return await ctx.runMutation(internal.automation.recordReminder, {
      nonce,
      reminderKey,
      status,
      error: typeof error === "string" ? error : undefined,
    });
  }),
});

http.route({
  path: "/n8n/workflow-errors",
  method: "POST",
  handler: signedRoute(async (ctx, nonce, body) => {
    const { executionId, workflowName, nodeName, message } = body;
    if (
      typeof executionId !== "string" ||
      typeof workflowName !== "string" ||
      typeof nodeName !== "string" ||
      typeof message !== "string"
    ) {
      return "bad_request";
    }
    return await ctx.runMutation(internal.automation.recordWorkflowError, {
      nonce,
      executionId,
      workflowName,
      nodeName,
      message,
    });
  }),
});

export default http;
