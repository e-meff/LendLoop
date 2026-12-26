"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { describeActivity, formatRange, localToday } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { useSubmit } from "@/lib/useSubmit";
import { ErrorText } from "./ErrorText";

type LoanView = FunctionReturnType<typeof api.loans.listMine>[number];
type Action = "approve" | "decline" | "cancel" | "markReturned";

const ACTION_LABELS: Record<Action, string> = {
  approve: "Approve",
  decline: "Decline",
  cancel: "Cancel request",
  markReturned: "Mark returned",
};

/** One request or loan. `people` says who is involved; `actions` are the buttons to show. */
export function LoanCard({
  loan,
  people,
  actions = [],
}: {
  loan: Omit<LoanView, "ownerName">;
  people: string;
  actions?: Action[];
}) {
  const mutations = {
    approve: useMutation(api.loans.approve),
    decline: useMutation(api.loans.decline),
    cancel: useMutation(api.loans.cancel),
    markReturned: useMutation(api.loans.markReturned),
  };
  const { busy, error, submit } = useSubmit();
  const isOverdue = loan.status === "approved" && loan.endDate < localToday();
  const now = useNow();

  return (
    <li className="card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{loan.toolName}</span>
        <span className="badge">{loan.status}</span>
        {isOverdue && (
          <span className="badge bg-red-100 text-red-800">overdue</span>
        )}
      </div>
      <p className="mt-1 text-sm text-stone-600">
        {formatRange(loan.startDate, loan.endDate)} · {people}
      </p>
      {loan.activity.length > 0 && (
        <ul className="mt-2 text-xs text-stone-500">
          {loan.activity.map((event) => (
            <li key={event._id}>{describeActivity(event, now)}</li>
          ))}
        </ul>
      )}
      {actions.length > 0 && (
        <div className="mt-3 flex gap-2">
          {actions.map((action, index) => (
            <button
              key={action}
              className={index === 0 ? "btn btn-primary" : "btn"}
              disabled={busy}
              onClick={() =>
                submit(() => mutations[action]({ loanId: loan._id }))
              }
            >
              {ACTION_LABELS[action]}
            </button>
          ))}
        </div>
      )}
      <ErrorText message={error} />
    </li>
  );
}
