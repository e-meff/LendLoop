import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { HEADERS, signedHeaders, verifySignature } from "../convex/lib/hmac";
import {
  addTool,
  approvedLoan,
  type Backend,
  requestTool,
  setToday,
  setup,
  TODAY,
} from "./helpers";

const OUT = "convex-to-n8n-secret";
const IN = "n8n-to-convex-secret";

let b: Backend;
beforeEach(async () => {
  vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.test/webhook");
  vi.stubEnv("CONVEX_TO_N8N_SECRET", OUT);
  vi.stubEnv("N8N_TO_CONVEX_SECRET", IN);
  b = await setup();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Calls a Convex HTTP endpoint the way n8n does. */
async function post(path: string, data: object, headers?: Record<string, string>) {
  const body = JSON.stringify(data);
  const response = await b.t.fetch(path, {
    method: "POST",
    headers: headers ?? (await signedHeaders(IN, body)),
    body,
  });
  return { status: response.status, data: await response.json() };
}

const overdue = () => post("/n8n/overdue-loans", {});
const writeBack = (reminderKey: string, status: string) =>
  post("/n8n/reminder-result", { reminderKey, status });
const events = () =>
  b.t.run((ctx) => ctx.db.query("automationEvents").collect());
const reminders = async () =>
  (await events()).filter((event) => event.type === "overdue_reminder");

describe("signed endpoints", () => {
  const paths = [
    "/n8n/overdue-loans",
    "/n8n/reminder-result",
    "/n8n/workflow-errors",
  ];

  test.each(paths)("%s rejects unsigned, wrongly signed and stale calls", async (path) => {
    expect((await post(path, {}, {})).status).toBe(401);
    // Signed with the other direction's secret.
    expect((await post(path, {}, await signedHeaders(OUT, "{}"))).status).toBe(401);
    const old = await signedHeaders(IN, "{}", Date.now() - 6 * 60_000);
    expect(await post(path, {}, old)).toEqual({
      status: 401,
      data: { error: "stale timestamp" },
    });
  });

  test("a replayed request is rejected", async () => {
    const headers = await signedHeaders(IN, "{}");
    expect((await post("/n8n/overdue-loans", {}, headers)).status).toBe(200);
    expect((await post("/n8n/overdue-loans", {}, headers)).status).toBe(409);
  });

  test("nonces are deleted only after their timestamp has expired", async () => {
    // Timestamp almost 5 minutes ahead: valid for almost 10 minutes from now.
    const headers = await signedHeaders(IN, "{}", Date.now() + 299_000);
    await post("/n8n/overdue-loans", {}, headers);
    vi.setSystemTime(Date.now() + 590_000);
    await b.t.mutation(internal.automation.deleteOldNonces, {});
    expect((await post("/n8n/overdue-loans", {}, headers)).status).toBe(409);
    vi.setSystemTime(Date.now() + 20_000);
    await b.t.mutation(internal.automation.deleteOldNonces, {});
    expect((await post("/n8n/overdue-loans", {}, headers)).status).toBe(401);
  });

  test("a signed but malformed body is a 400", async () => {
    expect((await post("/n8n/reminder-result", { status: "sent" })).status).toBe(400);
  });
});

describe("overdue reminders", () => {
  test("returns only overdue loans, with only the fields n8n needs", async () => {
    await approvedLoan(b, "2026-03-10", "2026-03-12");
    expect((await overdue()).data).toEqual({ reminders: [] });
    setToday("2026-03-12"); // due today is not overdue
    expect((await overdue()).data).toEqual({ reminders: [] });
    setToday("2026-03-13");
    expect((await overdue()).data).toEqual({
      reminders: [
        {
          reminderKey: expect.stringMatching(/^overdue:.+:2026-03-13$/),
          borrowerName: "Ben",
          toolName: "Cordless drill",
          dueDate: "2026-03-12",
        },
      ],
    });
  });

  test("a returned loan gets no reminder", async () => {
    const { loanId } = await approvedLoan(b);
    await b.lender.mutation(api.loans.markReturned, { loanId });
    setToday("2026-03-20");
    expect((await overdue()).data).toEqual({ reminders: [] });
  });

  test("a retry after a partial failure returns only the unfinished reminders", async () => {
    await approvedLoan(b);
    await approvedLoan(b);
    setToday("2026-03-13");
    const [first, second] = (await overdue()).data.reminders;
    await writeBack(first.reminderKey, "sent");
    await writeBack(second.reminderKey, "failed");
    expect((await overdue()).data.reminders).toEqual([second]);
    await writeBack(second.reminderKey, "sent");
    expect((await overdue()).data.reminders).toEqual([]);
    expect(await reminders()).toHaveLength(2); // retries created no extra rows

    setToday("2026-03-14"); // a new day means a new reminder
    expect((await overdue()).data.reminders).toHaveLength(2);
  });

  test("write-backs are idempotent, and a late failure cannot undo 'sent'", async () => {
    await approvedLoan(b);
    setToday("2026-03-13");
    const [{ reminderKey }] = (await overdue()).data.reminders;
    expect((await writeBack(reminderKey, "sent")).data).toEqual({ duplicate: false, status: "sent" });
    expect((await writeBack(reminderKey, "sent")).data).toEqual({ duplicate: true, status: "sent" });
    expect((await writeBack(reminderKey, "failed")).data).toEqual({ duplicate: true, status: "sent" });
    expect(await reminders()).toMatchObject([{ status: "sent", attempts: 1 }]);
  });

  test("only reminder keys we issued can be written back", async () => {
    const { loanId } = await approvedLoan(b);
    expect((await writeBack(`request_created:${loanId}`, "sent")).status).toBe(404);
    expect((await writeBack("overdue:made-up:2026-03-13", "sent")).status).toBe(404);
  });

  test("the reminder shows up as activity on the borrower's loan", async () => {
    await approvedLoan(b);
    setToday("2026-03-13");
    const [{ reminderKey }] = (await overdue()).data.reminders;
    await writeBack(reminderKey, "sent");
    const [loan] = await b.borrower.query(api.loans.listMine, {});
    expect(loan.activity[0]).toMatchObject({
      type: "overdue_reminder",
      status: "sent",
      updatedAt: Date.now(),
    });
  });
});

describe("request notifications", () => {
  function mockN8n(statuses: number[]) {
    const requests: Request[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      requests.push(new Request(url, init));
      return new Response(null, { status: statuses[requests.length - 1] ?? 200 });
    });
    return requests;
  }
  const flush = () => b.t.finishAllScheduledFunctions(vi.runAllTimers);

  test("sends a signed payload with only the needed fields", async () => {
    const requests = mockN8n([]);
    await requestTool(b.borrower, await addTool(b.lender), TODAY, TODAY);
    await flush();
    expect(requests).toHaveLength(1);
    const body = await requests[0].text();
    expect((await verifySignature(OUT, requests[0].headers, body)).ok).toBe(true);
    expect(JSON.parse(body)).toEqual({
      eventKey: expect.stringMatching(/^request_created:/),
      event: "request_created",
      recipientName: "Lena",
      toolName: "Cordless drill",
      startDate: TODAY,
      endDate: TODAY,
    });
  });

  test("notifies the borrower about approval and return", async () => {
    const requests = mockN8n([]);
    const { loanId } = await approvedLoan(b);
    await flush();
    await b.lender.mutation(api.loans.markReturned, { loanId });
    await flush();
    const sent = await Promise.all(requests.map((request) => request.json()));
    expect(sent.map((p) => [p.event, p.recipientName])).toEqual([
      ["request_created", "Lena"],
      ["request_approved", "Ben"],
      ["request_returned", "Ben"],
    ]);
  });

  test("retries with the same event key but a fresh nonce", async () => {
    const requests = mockN8n([500, 503, 200]);
    await requestTool(b.borrower, await addTool(b.lender), TODAY, TODAY);
    await flush();
    expect(requests).toHaveLength(3);
    const bodies = await Promise.all(requests.map((request) => request.text()));
    expect(new Set(bodies).size).toBe(1);
    expect(new Set(requests.map((r) => r.headers.get(HEADERS.nonce))).size).toBe(3);
    expect(await events()).toMatchObject([{ status: "sent", attempts: 3 }]);
  });

  test("gives up after four attempts and records the failure", async () => {
    const requests = mockN8n([500, 500, 500, 500]);
    await requestTool(b.borrower, await addTool(b.lender), TODAY, TODAY);
    await flush();
    expect(requests).toHaveLength(4);
    expect(await events()).toMatchObject([
      { status: "failed", attempts: 4, error: "n8n responded with 500" },
    ]);
  });

  test("a rejected mutation sends nothing", async () => {
    const requests = mockN8n([]);
    const toolId = await addTool(b.lender);
    await expect(requestTool(b.lender, toolId, TODAY, TODAY)).rejects.toThrow();
    await flush();
    expect(requests).toHaveLength(0);
    expect(await events()).toEqual([]);
  });
});

test("workflow errors are stored once per execution", async () => {
  const error = {
    executionId: "42",
    workflowName: "Overdue reminders",
    nodeName: "Send",
    message: "boom",
  };
  expect((await post("/n8n/workflow-errors", error)).data).toEqual({ duplicate: false });
  expect((await post("/n8n/workflow-errors", error)).data).toEqual({ duplicate: true });
  expect(await b.admin.query(api.automation.listWorkflowErrors, {})).toMatchObject([error]);
});
