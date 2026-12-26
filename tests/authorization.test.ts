import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import {
  addTool,
  approvedLoan,
  type Backend,
  drill,
  requestTool,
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

describe("public access", () => {
  test("the public list returns name and category only", async () => {
    await addTool(b.lender);
    const tools = await b.t.query(api.tools.listPublic, { today: TODAY });
    expect(tools).toEqual([{ name: "Cordless drill", category: "power tools" }]);
  });

  test("the public list hides tools that are out on loan", async () => {
    await approvedLoan(b);
    expect(await b.t.query(api.tools.listPublic, { today: TODAY })).toEqual([]);
  });

  test("signed-out callers are rejected everywhere else", async () => {
    const toolId = await addTool(b.lender);
    const loanId = await requestTool(b.borrower, toolId, TODAY, TODAY);
    const calls = [
      () => b.t.query(api.tools.list, { today: TODAY }),
      () => b.t.query(api.tools.listMine, { today: TODAY }),
      () => b.t.query(api.loans.listMine, {}),
      () => b.t.query(api.loans.listIncoming, {}),
      () => b.t.query(api.loans.listAll, {}),
      () => b.t.query(api.users.listForAdmin, {}),
      () => b.t.query(api.automation.listWorkflowErrors, {}),
      () => b.t.mutation(api.users.ensureCurrent, {}),
      () => b.t.mutation(api.tools.create, drill),
      () => b.t.mutation(api.tools.update, { toolId, ...drill }),
      () => b.t.mutation(api.tools.remove, { toolId }),
      () =>
        b.t.mutation(api.loans.request, {
          toolId,
          startDate: TODAY,
          endDate: TODAY,
        }),
      () => b.t.mutation(api.loans.approve, { loanId }),
      () => b.t.mutation(api.loans.decline, { loanId }),
      () => b.t.mutation(api.loans.cancel, { loanId }),
      () => b.t.mutation(api.loans.markReturned, { loanId }),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toThrow(/signed in/);
    }
  });
});

describe("tools", () => {
  test("only the owner can edit, not even an admin", async () => {
    const toolId = await addTool(b.lender);
    const edit = { toolId, ...drill, name: "Hammer drill" };
    await expect(b.other.mutation(api.tools.update, edit)).rejects.toThrow(
      /your own/,
    );
    await expect(b.admin.mutation(api.tools.update, edit)).rejects.toThrow(
      /your own/,
    );
    await b.lender.mutation(api.tools.update, edit);
    const [tool] = await b.lender.query(api.tools.listMine, { today: TODAY });
    expect(tool.name).toBe("Hammer drill");
  });

  test("a user cannot delete someone else's tool, an admin can", async () => {
    const toolId = await addTool(b.lender);
    await expect(
      b.other.mutation(api.tools.remove, { toolId }),
    ).rejects.toThrow(/your own/);
    await b.admin.mutation(api.tools.remove, { toolId });
    expect(await b.lender.query(api.tools.listMine, { today: TODAY })).toEqual(
      [],
    );
  });

  test("an owner cannot delete a tool with an active loan", async () => {
    const { toolId, loanId } = await approvedLoan(b);
    await expect(
      b.lender.mutation(api.tools.remove, { toolId }),
    ).rejects.toThrow(/active loan/);
    await b.lender.mutation(api.loans.markReturned, { loanId });
    await b.lender.mutation(api.tools.remove, { toolId });
  });

  test("an admin removal keeps the active loan, which can still be returned", async () => {
    const { toolId, loanId } = await approvedLoan(b);
    await b.admin.mutation(api.tools.remove, { toolId });
    await b.lender.mutation(api.loans.markReturned, { loanId });
  });

  test("blank names and unknown categories are rejected", async () => {
    await expect(
      b.lender.mutation(api.tools.create, { ...drill, name: "  " }),
    ).rejects.toThrow(/1 to 80/);
    await expect(
      b.lender.mutation(api.tools.create, {
        ...drill,
        category: "cars" as "garden",
      }),
    ).rejects.toThrow();
  });
});

describe("loans", () => {
  test("only the tool's owner can approve, decline or mark returned", async () => {
    const toolId = await addTool(b.lender);
    const loanId = await requestTool(b.borrower, toolId, TODAY, TODAY);
    for (const client of [b.borrower, b.other, b.admin]) {
      for (const action of ["approve", "decline", "markReturned"] as const) {
        await expect(
          client.mutation(api.loans[action], { loanId }),
        ).rejects.toThrow(/not found/);
      }
    }
  });

  test("only the borrower can cancel", async () => {
    const toolId = await addTool(b.lender);
    const loanId = await requestTool(b.borrower, toolId, TODAY, TODAY);
    for (const client of [b.lender, b.other, b.admin]) {
      await expect(
        client.mutation(api.loans.cancel, { loanId }),
      ).rejects.toThrow(/not found/);
    }
    await b.borrower.mutation(api.loans.cancel, { loanId });
  });

  test("each person sees only loans they are part of", async () => {
    await approvedLoan(b);
    expect(await b.borrower.query(api.loans.listMine, {})).toHaveLength(1);
    expect(await b.lender.query(api.loans.listIncoming, {})).toHaveLength(1);
    expect(await b.other.query(api.loans.listMine, {})).toEqual([]);
    expect(await b.other.query(api.loans.listIncoming, {})).toEqual([]);
  });
});

describe("admin", () => {
  test("admin-only functions reject normal users", async () => {
    const [user] = await b.admin.query(api.users.listForAdmin, {});
    const setTrusted = { userId: user._id, trusted: true };
    await expect(b.lender.query(api.loans.listAll, {})).rejects.toThrow(
      /Admins only/,
    );
    await expect(b.lender.query(api.users.listForAdmin, {})).rejects.toThrow(
      /Admins only/,
    );
    await expect(
      b.lender.query(api.automation.listWorkflowErrors, {}),
    ).rejects.toThrow(/Admins only/);
    await expect(
      b.lender.mutation(api.users.setTrustedLender, setTrusted),
    ).rejects.toThrow(/Admins only/);
  });

  test("an admin sees all loans and can mark a trusted lender", async () => {
    await approvedLoan(b);
    expect(await b.admin.query(api.loans.listAll, {})).toHaveLength(1);
    const users = await b.admin.query(api.users.listForAdmin, {});
    const lena = users.find((user) => user.name === "Lena")!;
    await b.admin.mutation(api.users.setTrustedLender, {
      userId: lena._id,
      trusted: true,
    });
    const [tool] = await b.borrower.query(api.tools.list, { today: TODAY });
    expect(tool.trustedLender).toBe(true);
  });

  test("users cannot make themselves admin", async () => {
    // Signing in again, even with a "role" claim in the token, changes nothing.
    const sneaky = b.t.withIdentity({
      name: "Lena",
      issuer: "https://clerk.test",
      subject: "Lena",
      role: "admin",
    });
    await sneaky.mutation(api.users.ensureCurrent, {});
    expect((await sneaky.query(api.users.me, {}))?.role).toBe("user");
    // ensureCurrent takes no arguments, so a role cannot be passed in.
    await expect(
      b.lender.mutation(api.users.ensureCurrent, { role: "admin" } as never),
    ).rejects.toThrow();
  });

  test("setRole works, but only as an internal function", async () => {
    const users = await b.admin.query(api.users.listForAdmin, {});
    const lena = users.find((user) => user.name === "Lena")!;
    await b.t.mutation(internal.users.setRole, {
      userId: lena._id,
      role: "admin",
    });
    expect((await b.lender.query(api.users.me, {}))?.role).toBe("admin");
    const { setRole } = await import("../convex/users");
    expect(setRole).toHaveProperty("isInternal", true);
    expect(setRole).not.toHaveProperty("isPublic");
  });
});
