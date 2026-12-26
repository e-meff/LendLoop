"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { ToolForm } from "@/components/ToolForm";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { localToday } from "@/lib/format";
import { useSubmit } from "@/lib/useSubmit";

export default function ListingsPage() {
  const tools = useQuery(api.tools.listMine, { today: localToday() });
  const createTool = useMutation(api.tools.create);
  const updateTool = useMutation(api.tools.update);
  const removeTool = useMutation(api.tools.remove);
  // Which form is open: "new", a tool id, or none.
  const [editing, setEditing] = useState<"new" | Id<"tools"> | null>(null);
  const { busy, error, submit } = useSubmit();
  const close = () => setEditing(null);

  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">My listings</h1>
        <button className="btn btn-primary" onClick={() => setEditing("new")}>
          List a tool
        </button>
      </div>
      <ErrorText message={error} />
      {editing === "new" && (
        <div className="mb-4">
          <ToolForm submitLabel="Add tool" onSave={createTool} onDone={close} />
        </div>
      )}
      <ListState items={tools} empty="You have not listed any tools yet.">
        {tools?.map((tool) =>
          editing === tool._id ? (
            <li key={tool._id}>
              <ToolForm
                initial={{
                  name: tool.name,
                  category: tool.category,
                  condition: tool.condition,
                  description: tool.description,
                }}
                submitLabel="Save changes"
                onSave={(fields) => updateTool({ toolId: tool._id, ...fields })}
                onDone={close}
              />
            </li>
          ) : (
            <li key={tool._id} className="card">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{tool.name}</span>
                <span className="badge">{tool.category}</span>
                <span className="badge">{tool.condition}</span>
                {!tool.available && (
                  <span className="badge bg-amber-100 text-amber-800">
                    on loan
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm">{tool.description}</p>
              <div className="mt-3 flex gap-2">
                <button className="btn" onClick={() => setEditing(tool._id)}>
                  Edit
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Delete "${tool.name}"?`)) {
                      void submit(() => removeTool({ toolId: tool._id }));
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ),
        )}
      </ListState>
    </>
  );
}
