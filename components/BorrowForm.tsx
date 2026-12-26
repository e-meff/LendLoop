"use client";

import { useMutation } from "convex/react";
import { type FormEvent, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { localToday } from "@/lib/format";
import { useSubmit } from "@/lib/useSubmit";
import { ErrorText } from "./ErrorText";

export function BorrowForm({ toolId }: { toolId: Id<"tools"> }) {
  const requestLoan = useMutation(api.loans.request);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit();

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSent(false);
    if (await submit(() => requestLoan({ toolId, startDate, endDate }))) {
      setSent(true);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">
          From
          <input
            type="date"
            className="field"
            required
            min={localToday()}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </label>
        <label className="text-xs">
          To
          <input
            type="date"
            className="field"
            required
            min={startDate || localToday()}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </label>
        <button className="btn btn-primary" disabled={busy}>
          Request to borrow
        </button>
      </div>
      {sent && (
        <p role="status" className="mt-2 text-sm text-emerald-800">
          Request sent. See My requests.
        </p>
      )}
      <ErrorText message={error} />
    </form>
  );
}
