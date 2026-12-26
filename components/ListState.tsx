/** Shows "Loading…" or an empty message, otherwise the list. */
export function ListState({
  items,
  empty,
  children,
}: {
  items: unknown[] | undefined;
  empty: string;
  children: React.ReactNode;
}) {
  if (items === undefined) return <p className="text-stone-600">Loading…</p>;
  if (items.length === 0) return <p className="text-stone-600">{empty}</p>;
  return <ul className="grid gap-3">{children}</ul>;
}
