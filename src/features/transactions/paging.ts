/** How the history is cut into pages, and totals that must cover every page. */
export const PAGE_SIZE = 100;

export type MoneyTotal = { currency: string; amountMinor: number };
export type TagSummary = { totals: MoneyTotal[]; months: (MoneyTotal & { month: string })[] };

/** Expense totals for one tag, worked out before the list is cut into pages. */
export function tagSummary(
  rows: { kind: string; currency: string; amountMinor: number; occurredOn: string }[],
): TagSummary {
  const totals = new Map<string, number>();
  const months = new Map<string, number>();
  for (const row of rows) {
    if (row.kind !== "expense") continue;
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amountMinor);
    const key = `${row.occurredOn.slice(0, 7)} ${row.currency}`;
    months.set(key, (months.get(key) ?? 0) + row.amountMinor);
  }
  return {
    totals: [...totals].map(([currency, amountMinor]) => ({ currency, amountMinor })),
    months: [...months]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, amountMinor]) => {
        const [month = "", currency = ""] = key.split(" ");
        return { month, currency, amountMinor };
      }),
  };
}

/** A new entry can push a row onto the next page between requests; show it once. */
export function mergePages<T extends { id: string }>(pages: { rows: T[] }[]): T[] {
  return [...new Map(pages.flatMap((page) => page.rows).map((row) => [row.id, row])).values()];
}
