import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import {
  dayInTimeZone,
  isValidDay,
  rangesOverlap,
} from "../convex/lib/dates";
import {
  addTool,
  approvedLoan,
  type Backend,
  loanStatus,
  requestTool,
  setToday,
  setup,
  TODAY,
} from "./helpers";

let b: Backend;
beforeEach(async () => {
  b = await setup();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("date helpers", () => {
  const range = (startDate: string, endDate: string) => ({ startDate, endDate });

  test.each([
    ["same day", "2026-03-10", "2026-03-10", true],
    ["touches the first day", "2026-03-08", "2026-03-10", true],
    ["touches the last day", "2026-03-12", "2026-03-15", true],
    ["contains it", "2026-03-01", "2026-03-30", true],
    ["ends the day before", "2026-03-08", "2026-03-09", false],
    ["starts the day after", "2026-03-13", "2026-03-15", false],
  ])("overlap with 10-12 March: %s", (_name, start, end, expected) => {
    const booked = range("2026-03-10", "2026-03-12");
    expect(rangesOverlap(booked, range(start, end))).toBe(expected);
    expect(rangesOverlap(range(start, end), booked)).toBe(expected);
  });

  test("isValidDay rejects impossible and malformed days", () => {
    expect(isValidDay("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-29", "2026-13-01", "2026-3-1", "", "today"]) {
      expect(isValidDay(bad)).toBe(false);
    }
  });

  test("dayInTimeZone uses the neighborhood's day, not UTC's", () => {
    const lateEveningUtc = Date.parse("2026-03-10T20:00:00Z");
    expect(dayInTimeZone(lateEveningUtc, "UTC")).toBe("2026-03-10");
    expect(dayInTimeZone(lateEveningUtc, "Asia/Bangkok")).toBe("2026-03-11");
  });
});

describe("requesting", () => {
  test("rejects past, reversed and invalid dates", async () => {
    const toolId = await addTool(b.lender);
    const request = (start: string, end: string) =>
      requestTool(b.borrower, toolId, start, end);
    await expect(request("2026-03-09", "2026-03-11")).rejects.toThrow(/past/);
    await expect(request("2026-03-12", "2026-03-11")).rejects.toThrow(/before/);
    await expect(request("2026-02-30", "2026-03-11")).rejects.toThrow(/valid/);
    await request(TODAY, TODAY); // today is allowed
  });

  test("you cannot borrow your own tool", async () => {
    const toolId = await addTool(b.lender);
    await expect(requestTool(b.lender, toolId, TODAY, TODAY)).rejects.toThrow(
      /your own/,
    );
  });

  test("a removed tool cannot be requested, and its pending requests are declined", async () => {
    const toolId = await addTool(b.lender);
    const loanId = await requestTool(b.borrower, toolId, TODAY, TODAY);
    await b.lender.mutation(api.tools.remove, { toolId });
    expect(await loanStatus(b.t, loanId)).toBe("declined");
    await expect(requestTool(b.other, toolId, TODAY, TODAY)).rejects.toThrow(
      /not found/,
    );
  });

  test("dates already booked are rejected, adjacent dates are fine", async () => {
    const { toolId } = await approvedLoan(b); // 10-12 March
    await expect(
      requestTool(b.other, toolId, "2026-03-12", "2026-03-14"),
    ).rejects.toThrow(/already booked/);
    await requestTool(b.other, toolId, "2026-03-13", "2026-03-14");
  });

  test("the same borrower cannot file the same request twice", async () => {
    const toolId = await addTool(b.lender);
    await requestTool(b.borrower, toolId, TODAY, TODAY);
    await expect(requestTool(b.borrower, toolId, TODAY, TODAY)).rejects.toThrow(
      /already requested/,
    );
  });
});

describe("approving", () => {
  test("of two overlapping requests approved at once, exactly one wins", async () => {
    const toolId = await addTool(b.lender);
    const first = await requestTool(b.borrower, toolId, "2026-03-10", "2026-03-12");
    const second = await requestTool(b.other, toolId, "2026-03-11", "2026-03-13");
    const results = await Promise.allSettled([
      b.lender.mutation(api.loans.approve, { loanId: first }),
      b.lender.mutation(api.loans.approve, { loanId: second }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
  });

  test("a request whose dates have passed cannot be approved", async () => {
    const toolId = await addTool(b.lender);
    const loanId = await requestTool(b.borrower, toolId, TODAY, TODAY);
    setToday("2026-03-11");
    await expect(
      b.lender.mutation(api.loans.approve, { loanId }),
    ).rejects.toThrow(/passed/);
  });

  test("an overdue tool stays unavailable until it is returned", async () => {
    const { toolId, loanId } = await approvedLoan(b); // ends 12 March
    const later = "2026-03-20";
    setToday(later);
    await expect(requestTool(b.other, toolId, later, later)).rejects.toThrow(
      /already booked/,
    );
    const isAvailable = async () =>
      (await b.other.query(api.tools.list, { today: later }))[0].available;
    expect(await isAvailable()).toBe(false);
    await b.lender.mutation(api.loans.markReturned, { loanId });
    expect(await isAvailable()).toBe(true);
    await requestTool(b.other, toolId, later, later);
  });
});

describe("state transitions", () => {
  // Every action from every status. Only four combinations are legal.
  const statuses = [
    "pending",
    "approved",
    "declined",
    "cancelled",
    "returned",
  ] as const;
  const actions = [
    ["approve", "pending", "approved"],
    ["decline", "pending", "declined"],
    ["cancel", "pending", "cancelled"],
    ["markReturned", "approved", "returned"],
  ] as const;

  for (const [action, from, to] of actions) {
    for (const status of statuses) {
      const legal = status === from;
      test(`${action} on ${status} ${legal ? `gives ${to}` : "fails"}`, async () => {
        const toolId = await addTool(b.lender);
        const loanId = await requestTool(b.borrower, toolId, TODAY, TODAY);
        await b.t.run((ctx) => ctx.db.patch("loans", loanId, { status }));
        const actor = action === "cancel" ? b.borrower : b.lender;
        const call = actor.mutation(api.loans[action], { loanId });
        if (legal) await call;
        else await expect(call).rejects.toThrow(`already ${status}`);
        expect(await loanStatus(b.t, loanId)).toBe(legal ? to : status);
      });
    }
  }
});
