"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { BorrowForm } from "@/components/BorrowForm";
import { ListState } from "@/components/ListState";
import { CATEGORIES, type ToolFields } from "@/components/ToolForm";
import { api } from "@/convex/_generated/api";
import { formatRange, localToday } from "@/lib/format";

export default function ToolsPage() {
  const [category, setCategory] = useState<ToolFields["category"] | "">("");
  const tools = useQuery(api.tools.list, {
    today: localToday(),
    category: category || undefined,
  });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">All tools</h1>
        <label className="flex items-center gap-2 text-sm">
          Category
          <select
            className="field"
            value={category}
            onChange={(e) => setCategory(e.target.value as typeof category)}
          >
            <option value="">all</option>
            {CATEGORIES.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <ListState items={tools} empty="No tools here yet.">
        {tools?.map((tool) => (
          <li key={tool._id} className="card">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{tool.name}</span>
              <span className="badge">{tool.category}</span>
              <span className="badge">{tool.condition}</span>
              <span
                className={
                  tool.available
                    ? "badge bg-emerald-100 text-emerald-800"
                    : "badge bg-amber-100 text-amber-800"
                }
              >
                {tool.available ? "available" : "on loan"}
              </span>
            </div>
            <p className="mt-1 text-sm">{tool.description}</p>
            <p className="mt-1 text-sm text-stone-600">
              Lent by {tool.isMine ? "you" : tool.ownerName}
              {tool.trustedLender && (
                <span className="badge ml-2 bg-sky-100 text-sky-800">
                  Trusted Lender
                </span>
              )}
            </p>
            {tool.booked.length > 0 && (
              <p className="mt-1 text-xs text-stone-500">
                Booked:{" "}
                {tool.booked
                  .map((range) => formatRange(range.startDate, range.endDate))
                  .join(", ")}
              </p>
            )}
            {!tool.isMine && <BorrowForm toolId={tool._id} />}
          </li>
        ))}
      </ListState>
    </>
  );
}
