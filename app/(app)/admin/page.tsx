"use client";

import { useMutation, useQuery } from "convex/react";
import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { LoanCard } from "@/components/LoanCard";
import { api } from "@/convex/_generated/api";
import { localToday, timeAgo } from "@/lib/format";
import { useNow } from "@/lib/useNow";
import { useSubmit } from "@/lib/useSubmit";

/** Hiding this page is only cosmetic. Each query below checks the admin role in Convex. */
export default function AdminPage() {
  const me = useQuery(api.users.me);
  if (me === undefined) return null;
  if (me?.role !== "admin") return <p>This page is for admins.</p>;
  return (
    <div className="grid gap-10">
      <Listings />
      <Users />
      <Loans />
      <WorkflowErrors />
    </div>
  );
}

function Listings() {
  const tools = useQuery(api.tools.list, { today: localToday() });
  const removeTool = useMutation(api.tools.remove);
  const { busy, error, submit } = useSubmit();
  return (
    <section>
      <h1 className="mb-3 text-xl font-bold">Listings</h1>
      <ErrorText message={error} />
      <ListState items={tools} empty="No listings.">
        {tools?.map((tool) => (
          <li key={tool._id} className="card flex items-center justify-between">
            <span>
              {tool.name}{" "}
              <span className="text-sm text-stone-600">
                by {tool.ownerName}
              </span>
            </span>
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Remove "${tool.name}"?`)) {
                  void submit(() => removeTool({ toolId: tool._id }));
                }
              }}
            >
              Remove
            </button>
          </li>
        ))}
      </ListState>
    </section>
  );
}

function Users() {
  const users = useQuery(api.users.listForAdmin);
  const setTrustedLender = useMutation(api.users.setTrustedLender);
  const { busy, error, submit } = useSubmit();
  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">Lenders</h2>
      <ErrorText message={error} />
      <ListState items={users} empty="No users.">
        {users?.map((user) => (
          <li key={user._id} className="card">
            <label className="flex items-center justify-between">
              <span>
                {user.name} <span className="badge">{user.role}</span>
              </span>
              <span className="flex items-center gap-2 text-sm">
                Trusted Lender
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={user.trustedLender}
                  onChange={(e) => {
                    const trusted = e.target.checked;
                    void submit(() =>
                      setTrustedLender({ userId: user._id, trusted }),
                    );
                  }}
                />
              </span>
            </label>
          </li>
        ))}
      </ListState>
    </section>
  );
}

function Loans() {
  const loans = useQuery(api.loans.listAll);
  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">All loans</h2>
      <ListState items={loans} empty="No loans.">
        {loans?.map((loan) => (
          <LoanCard
            key={loan._id}
            loan={loan}
            people={`${loan.ownerName} → ${loan.borrowerName}`}
          />
        ))}
      </ListState>
    </section>
  );
}

function WorkflowErrors() {
  const errors = useQuery(api.automation.listWorkflowErrors);
  const now = useNow();
  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">Automation errors</h2>
      <ListState items={errors} empty="No failed workflows.">
        {errors?.map((error) => (
          <li key={error._id} className="card text-sm">
            <span className="font-medium">{error.workflowName}</span> failed at{" "}
            {error.nodeName}, {timeAgo(error._creationTime, now)}
            <p className="text-stone-600">{error.message}</p>
          </li>
        ))}
      </ListState>
    </section>
  );
}
