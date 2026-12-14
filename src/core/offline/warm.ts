import { getMessages } from "@/features/sms/functions";
import { messagesQuery } from "@/features/sms/queries";
import { getAdviceAccess } from "@/features/advice/functions";
import { accessQuery } from "@/features/advice/queries";
/**
 * Loads the main pages' data while online so they open offline even if never visited.
 * Query keys must match the ones the routes use. Runs one request at a time to stay
 * out of the way of whatever the user is doing.
 */
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { listAccounts } from "@/features/accounts/functions";
import { getSettings } from "@/features/settings/functions";
import { listBudgets } from "@/features/budgets/functions";
import { getCalendar, getDashboard } from "@/features/analytics/functions";
import { historyQuery, recentRecordedQuery, recurringQuery } from "@/features/transactions/queries";
import { cashflowQuery, planningQuery } from "@/features/planning/queries";
import { getCashflow } from "@/features/planning/cashflow.functions";
import { listPlanning } from "@/features/planning/functions";
import { getWealthReport } from "@/features/planning/wealth.functions";
import { getInsights } from "@/features/insights/functions";
import { defaultInsightsFilter } from "@/features/insights/service";
import { listGroups } from "@/features/groups/functions";
import { qk } from "@/shared/queries";
import { toISODate } from "@/shared/dates";

export async function warmOfflineData(qc: QueryClient, stopped: () => boolean) {
  const month = toISODate(new Date()).slice(0, 7);
  const insights = defaultInsightsFilter();
  const queries: [QueryKey, () => Promise<unknown>][] = [
    [qk.accounts, () => listAccounts()],
    [qk.settings, () => getSettings()],
    [qk.dashboard("1M"), () => getDashboard({ data: { range: "1M" } })],
    [cashflowQuery.queryKey, () => getCashflow()],
    [qk.calendar(month), () => getCalendar({ data: { month } })],
    [qk.budgets, () => listBudgets()],
    [planningQuery.queryKey, () => listPlanning()],
    [["money", "insights", insights], () => getInsights({ data: insights })],
    [["money", "wealth", "ALL", null], () => getWealthReport({ data: { range: "ALL" } })],
    [["money", "groups"], () => listGroups()],
    [messagesQuery.queryKey, () => getMessages()],
    [accessQuery.queryKey, () => getAdviceAccess()],
  ];
  // The history is paged, and these two have their own query shapes.
  if (!stopped() && navigator.onLine) await qc.prefetchInfiniteQuery(historyQuery({}));
  if (!stopped() && navigator.onLine) await qc.prefetchQuery(recentRecordedQuery());
  if (!stopped() && navigator.onLine) await qc.prefetchQuery(recurringQuery);
  for (const [queryKey, queryFn] of queries) {
    if (stopped() || !navigator.onLine) return;
    await qc.prefetchQuery({ queryKey, queryFn });
  }
}
