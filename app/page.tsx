import { fetchQuery } from "convex/nextjs";
import { SignInCta } from "@/components/SignInCta";
import { api } from "@/convex/_generated/api";
import { dayInTimeZone } from "@/convex/lib/dates";

// Render per request, so the list is current.
export const dynamic = "force-dynamic";

function loadTools() {
  const today = dayInTimeZone(Date.now(), process.env.APP_TIMEZONE ?? "UTC");
  return fetchQuery(api.tools.listPublic, { today });
}

export default async function PublicPage() {
  const tools = await loadTools();

  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <header className="text-center">
        <h1 className="text-4xl font-bold">LendLoop</h1>
        <p className="mt-2 text-lg text-stone-600">
          Borrow what you need. Lend what you don&apos;t.
        </p>
        <div className="mt-6">
          <SignInCta />
        </div>
      </header>

      <h2 className="mt-12 mb-3 text-lg font-semibold">Available tools</h2>
      {tools.length === 0 ? (
        <p className="text-stone-600">No tools are available right now.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools.map((tool, index) => (
            // The public query returns no id on purpose, so the index is the key.
            <li key={index} className="card flex justify-between gap-2">
              <span className="font-medium">{tool.name}</span>
              <span className="badge self-center">{tool.category}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
