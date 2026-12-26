"use client";

import { type FormEvent, useState } from "react";
import type { Doc } from "@/convex/_generated/dataModel";
import { useSubmit } from "@/lib/useSubmit";
import { ErrorText } from "./ErrorText";

export const CATEGORIES = [
  "power tools",
  "garden",
  "kitchen",
  "camping",
  "other",
] as const;
const CONDITIONS = ["like new", "good", "fair"] as const;

export type ToolFields = Pick<
  Doc<"tools">,
  "name" | "category" | "condition" | "description"
>;

const EMPTY: ToolFields = {
  name: "",
  category: "power tools",
  condition: "good",
  description: "",
};

/** Used both to add a tool and to edit one. */
export function ToolForm({
  initial = EMPTY,
  submitLabel,
  onSave,
  onDone,
}: {
  initial?: ToolFields;
  submitLabel: string;
  onSave: (fields: ToolFields) => Promise<unknown>;
  onDone: () => void;
}) {
  const [fields, setFields] = useState(initial);
  const { busy, error, submit } = useSubmit();

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (await submit(() => onSave(fields))) onDone();
  }

  return (
    <form onSubmit={handleSubmit} className="card grid gap-3 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">
        Name
        <input
          className="field"
          required
          maxLength={80}
          value={fields.name}
          onChange={(e) => setFields({ ...fields, name: e.target.value })}
        />
      </label>
      <label className="text-sm">
        Category
        <select
          className="field"
          value={fields.category}
          onChange={(e) =>
            setFields({
              ...fields,
              category: e.target.value as ToolFields["category"],
            })
          }
        >
          {CATEGORIES.map((category) => (
            <option key={category}>{category}</option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        Condition
        <select
          className="field"
          value={fields.condition}
          onChange={(e) =>
            setFields({
              ...fields,
              condition: e.target.value as ToolFields["condition"],
            })
          }
        >
          {CONDITIONS.map((condition) => (
            <option key={condition}>{condition}</option>
          ))}
        </select>
      </label>
      <label className="text-sm sm:col-span-2">
        Short description
        <textarea
          className="field"
          rows={2}
          maxLength={500}
          value={fields.description}
          onChange={(e) =>
            setFields({ ...fields, description: e.target.value })
          }
        />
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn btn-primary" disabled={busy}>
          {submitLabel}
        </button>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
      <div className="sm:col-span-2">
        <ErrorText message={error} />
      </div>
    </form>
  );
}
