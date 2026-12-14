import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { qk } from "@/shared/queries";
import { getRecurringExpenses, importExistingTransactions, listTransactionPage } from "./functions";
import { PAGE_SIZE } from "./paging";

export type HistoryFilter = {
  kind?: "income" | "expense" | "transfer_in" | "transfer_out" | undefined;
  category?: string | undefined;
  search?: string;
  from?: string;
  to?: string;
  tag?: string;
};

export const historyQuery = (f: HistoryFilter) =>
  infiniteQueryOptions({
    queryKey: qk.transactions({ ...f, view: "pages" }),
    queryFn: ({ pageParam }) =>
      listTransactionPage({
        data: {
          ...f,
          search: f.search || undefined,
          from: f.from || null,
          to: f.to || null,
          offset: pageParam,
        },
      }),
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last.offset + PAGE_SIZE < last.total ? last.offset + PAGE_SIZE : undefined,
  });

export const recurringQuery = queryOptions({
  queryKey: ["money", "bill-patterns"],
  queryFn: () => getRecurringExpenses(),
});

/** Recorded entries between two dates, for duplicate checks. */
export const recordedQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: ["money", "import-existing", from, to],
    queryFn: () => importExistingTransactions({ data: { from, to } }),
  });

/** The last four months, kept for duplicate checks without a connection. */
export function recentRecordedQuery(today = new Date()) {
  const day = (offset: number) =>
    new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const from = day(-120);
  return queryOptions({
    queryKey: ["money", "import-existing", "recent"],
    queryFn: () => importExistingTransactions({ data: { from, to: day(1) } }),
  });
}
