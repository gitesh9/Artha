import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState, useTransition } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
} from "recharts";
import { getInsights } from "@/features/insights/functions";
import {
  previousPeriod,
  monthPeriod,
  budgetAllowance,
  defaultInsightsFilter,
} from "@/features/insights/service";
import { listAccounts } from "@/features/accounts/functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { PageError } from "@/shared/components/NavigationStatus";
import { formatMoney, fromMinor } from "@/shared/money";
import { toISODate, RANGES, rangeStart } from "@/shared/dates";
import { EXPENSE_CATEGORIES } from "@/shared/categories";
import { useOffline } from "@/core/offline/OfflineProvider";
import { requireSavedData } from "@/shared/query-loading";
import { loadPlanning } from "@/shared/financial-page";
import { ComparisonBookmarks } from "@/features/insights/ComparisonBookmarks";

const initial = defaultInsightsFilter;
type Filter = ReturnType<typeof initial>;
const options = (data: Filter) =>
  queryOptions({ queryKey: ["money", "insights", data], queryFn: () => getInsights({ data }) });
export const Route = createFileRoute("/_authenticated/insights")({
  head: () => ({
    meta: [
      { title: "Insights — Artha" },
      {
        name: "description",
        content: "Compare recorded spending, budget pace and category changes across periods.",
      },
      { property: "og:title", content: "Insights — Artha" },
      {
        property: "og:description",
        content: "Your spending direction and budget pace, side by side.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: async ({ context }) => {
    const q = options(initial());
    requireSavedData(context.queryClient, q.queryKey);
    await Promise.all([
      loadPlanning(context.queryClient),
      context.queryClient.ensureQueryData(q),
      context.queryClient.ensureQueryData({
        queryKey: ["accounts"],
        queryFn: () => listAccounts(),
      }),
    ]);
  },
  errorComponent: PageError,
  component: Insights,
});
function Insights() {
  const [filter, setFilter] = useState(() => initial()),
    [draft, setDraft] = useState(() => initial()),
    [pending, transition] = useTransition();
  const [mode, setMode] = useState("previous"),
    [monthA, setMonthA] = useState(initial().to.slice(0, 7)),
    [monthB, setMonthB] = useState(previousPeriod(initial().from, initial().to).to.slice(0, 7));
  const { data } = useSuspenseQuery(options(filter));
  const { data: accounts } = useSuspenseQuery({
    queryKey: ["accounts"],
    queryFn: () => listAccounts(),
  });
  const { online, entries } = useOffline();
  const fmt = (n: number) => formatMoney(n, data.baseCurrency);
  const Direction = data.delta > 0 ? ArrowUpRight : data.delta < 0 ? ArrowDownRight : Minus;
  const allowance = data.budgets.reduce((s, b) => s + b.allowance, 0),
    budgetSpent = data.budgets.reduce((s, b) => s + b.spent, 0);
  const monthlyLimit = data.budgets.reduce((s, b) => s + b.allowance, 0);
  const recordedDays = new Map(data.current.byDay.map((d) => [d.date, d.expense]));
  const daily = Array.from({ length: data.days }, (_, i) => {
    const date = new Date(Date.parse(filter.from) + i * 86400000).toISOString().slice(0, 10);
    return { date, expense: recordedDays.get(date) ?? 0 };
  });
  const periodEstimate = Math.round(data.dailyAverage * data.days);
  const update = (key: keyof Filter, value: string) => setDraft((v) => ({ ...v, [key]: value }));
  return (
    <>
      <PageHeader
        title="Insights"
        subtitle={`${filter.from} – ${filter.to} · ${data.baseCurrency} · ${pending ? "Updating…" : "Recorded expenses"}`}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {RANGES.filter((r) => r !== "ALL").map((r) => (
          <Button
            key={r}
            variant="outline"
            disabled={pending}
            onClick={() => {
              const from = rangeStart(r);
              if (!from) return;
              setMode("previous");
              setDraft((v) => ({ ...v, from, to: toISODate(new Date()) }));
            }}
          >
            {r}
          </Button>
        ))}
      </div>
      <form
        className="mb-6 grid gap-4 border-y py-5 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          let next = { ...draft };
          if (mode === "months") {
            const a = monthPeriod(monthA),
              b = monthPeriod(monthB);
            next = { ...draft, from: a.from, to: a.to, compareFrom: b.from, compareTo: b.to };
          } else if (mode === "previous") {
            const p = previousPeriod(draft.from, draft.to);
            next = { ...draft, compareFrom: p.from, compareTo: p.to };
          }
          transition(() => setFilter(next));
        }}
      >
        <label className="grid gap-2 text-sm">
          Compare with
          <select
            className="min-h-11 rounded-md border bg-background px-3"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="previous">Previous equal-length period</option>
            <option value="months">Month A vs month B</option>
            <option value="custom">Custom dates</option>
          </select>
        </label>
        {mode === "months" ? (
          <>
            <label className="grid gap-2 text-sm">
              Month A
              <Input
                type="month"
                required
                value={monthA}
                onChange={(e) => setMonthA(e.target.value)}
              />
            </label>
            <label className="grid gap-2 text-sm">
              Month B
              <Input
                type="month"
                required
                value={monthB}
                onChange={(e) => setMonthB(e.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            <label className="grid gap-2 text-sm">
              From
              <Input
                type="date"
                required
                max={draft.to}
                value={draft.from}
                onChange={(e) => update("from", e.target.value)}
              />
            </label>
            <label className="grid gap-2 text-sm">
              To
              <Input
                type="date"
                required
                min={draft.from}
                value={draft.to}
                onChange={(e) => update("to", e.target.value)}
              />
            </label>
          </>
        )}
        {mode === "custom" && (
          <>
            <label className="grid gap-2 text-sm">
              Earlier from
              <Input
                type="date"
                required
                max={draft.compareTo}
                value={draft.compareFrom}
                onChange={(e) => update("compareFrom", e.target.value)}
              />
            </label>
            <label className="grid gap-2 text-sm">
              Earlier to
              <Input
                type="date"
                required
                min={draft.compareFrom}
                value={draft.compareTo}
                onChange={(e) => update("compareTo", e.target.value)}
              />
            </label>
          </>
        )}
        <label className="grid gap-2 text-sm">
          Category
          <select
            className="min-h-11 rounded-md border bg-background px-3"
            value={draft.category}
            onChange={(e) => update("category", e.target.value)}
          >
            <option value="">All categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-sm">
          Account
          <select
            className="min-h-11 rounded-md border bg-background px-3"
            value={draft.accountId}
            onChange={(e) => update("accountId", e.target.value)}
          >
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <Button disabled={!online || pending}>Compare</Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const to = toISODate(new Date()),
                from = new Date(Date.parse(to) - 29 * 86400000).toISOString().slice(0, 10);
              setDraft((v) => ({ ...v, from, to }));
            }}
          >
            Last 30 days
          </Button>
        </div>
      </form>
      <ComparisonBookmarks
        filter={filter}
        select={(next) => {
          setDraft(next);
          setMode("custom");
          transition(() => setFilter(next));
        }}
      />
      <Panel>
        <h2 className="text-xl font-semibold">Spending by tag</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {filter.from} – {filter.to} · A bill with multiple tags appears in each tag total; totals
          are not additive.
        </p>
        {data.tags.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">No tagged expenses in this period.</p>
        ) : (
          <ul className="mt-4 divide-y">
            {data.tags.map((t) => (
              <li key={t.tag} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <Button asChild variant="link" className="px-0">
                  <Link
                    to="/transactions"
                    search={{ tag: t.tag, from: filter.from, to: filter.to }}
                  >
                    #{t.tag} · {t.count} entries
                  </Link>
                </Button>
                <span className="num font-medium">{fmt(t.amountMinor)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="mb-4 text-sm text-muted-foreground">
        Baseline {filter.compareFrom} – {filter.compareTo}. FX: {data.rates.source},{" "}
        {data.rates.date || "same currency only"}
        {data.rates.stale ? " · Stale rates" : ""}.{" "}
        {entries.length > 0
          ? `${entries.length} local entries await acknowledgement and are excluded.`
          : "Only acknowledged entries are included."}
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Panel card>
          <p className="text-sm text-muted-foreground">Spent</p>
          <p className="num mt-3 text-2xl font-semibold">{fmt(data.current.expense)}</p>
          <p className="mt-2 text-sm">{fmt(data.dailyAverage)} / day</p>
        </Panel>
        <Panel card>
          <p className="text-sm text-muted-foreground">Historical direction</p>
          <p
            className={`mt-3 flex items-center gap-2 text-xl font-semibold ${data.delta > 0 ? "text-expense" : "text-income"}`}
          >
            <Direction aria-hidden="true" />
            {data.delta > 0 ? "Up" : data.delta < 0 ? "Down" : "Unchanged"}
          </p>
          <p className="num mt-2 text-sm">
            {fmt(Math.abs(data.delta))}
            {data.percent === null
              ? " · No recorded baseline"
              : ` · ${Math.abs(data.percent).toFixed(1)}%`}
          </p>
        </Panel>
        <Panel card>
          <p className="text-sm text-muted-foreground">Budget pace · budgeted categories</p>
          <p className="mt-3 text-xl font-semibold">
            {data.budgets.length === 0
              ? "No budget"
              : budgetSpent > allowance
                ? "Above pace"
                : "Within pace"}
          </p>
          <p className="num mt-2 text-sm">
            {data.budgets.length > 0
              ? `${fmt(budgetSpent)} / ${fmt(allowance)}`
              : "Set category budgets for a target."}
          </p>
          <Button asChild variant="link" className="mt-1 px-0">
            <Link to="/budgets">Budgets</Link>
          </Button>
        </Panel>
        <Panel card>
          <p className="text-sm text-muted-foreground">Earlier daily average</p>
          <p className="num mt-3 text-2xl font-semibold">{fmt(data.earlierDailyAverage)}</p>
          <p className="mt-2 text-sm">
            {data.earlierDays} days vs {data.days} days
          </p>
        </Panel>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Panel>
          <h2 className="text-xl font-semibold">Cumulative spending</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Current · solid / previous · dashed / budgeted allowance · dotted
          </p>
          <div className="mt-5 h-72">
            <ResponsiveContainer>
              <LineChart
                accessibilityLayer
                data={data.pace.map((p) => ({
                  ...p,
                  current: p.current === null ? null : fromMinor(p.current, data.baseCurrency),
                  previous: p.previous === null ? null : fromMinor(p.previous, data.baseCurrency),
                  budget: fromMinor(
                    Math.round((monthlyLimit * p.day) / data.days),
                    data.baseCurrency,
                  ),
                }))}
              >
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="day" stroke="var(--muted-foreground)" />
                <YAxis stroke="var(--muted-foreground)" />
                <Tooltip />
                <Line
                  name="Current"
                  dataKey="current"
                  stroke="var(--expense)"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  name="Previous"
                  dataKey="previous"
                  stroke="var(--primary)"
                  strokeDasharray="6 4"
                  dot={false}
                  isAnimationActive={false}
                />
                {data.budgets.length > 0 && (
                  <Line
                    name="Budgeted allowance"
                    dataKey="budget"
                    stroke="var(--muted-foreground)"
                    strokeDasharray="2 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel>
          <h2 className="text-xl font-semibold">Category movement</h2>
          <div className="mt-5 h-72">
            <ResponsiveContainer>
              <BarChart
                accessibilityLayer
                data={data.categories.map((c) => ({
                  ...c,
                  current: fromMinor(c.current, data.baseCurrency),
                  previous: fromMinor(c.previous, data.baseCurrency),
                }))}
              >
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="category"
                  stroke="var(--muted-foreground)"
                  tick={{ fontSize: 11 }}
                />
                <YAxis stroke="var(--muted-foreground)" />
                <Tooltip />
                <Bar
                  name="Current"
                  dataKey="current"
                  fill="var(--expense)"
                  isAnimationActive={false}
                />
                <Bar
                  name="Previous"
                  dataKey="previous"
                  fill="var(--primary)"
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex gap-4 text-sm">
            <span className="text-expense">Current</span>
            <span className="text-primary">Previous</span>
          </div>
        </Panel>
      </div>
      <Panel>
        <h2 className="text-xl font-semibold">Daily pattern</h2>
        <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-7">
          {daily.map((d) => (
            <div
              key={d.date}
              className={`rounded-md border p-3 ${d.expense > data.dailyAverage ? "border-expense bg-expense/10" : "bg-muted"}`}
            >
              <p className="text-xs text-muted-foreground">{d.date}</p>
              <p className="num mt-2 break-words text-sm">{fmt(d.expense)}</p>
              <p className="mt-1 text-xs">
                {d.expense === 0
                  ? "Nothing recorded"
                  : d.expense > data.dailyAverage
                    ? "Above average"
                    : "At or below average"}
              </p>
            </div>
          ))}
        </div>
      </Panel>
      <p className="mt-5 text-sm text-muted-foreground">
        Selected-period run rate: {fmt(periodEstimate)} over {data.days} days at the recorded
        average. This is descriptive, not a prediction; missing entries and upcoming bills are not
        inferred.
      </p>
      <Panel>
        <h2 className="text-xl font-semibold">Largest contributing entries</h2>
        <ul className="mt-4 divide-y">
          {data.largest.map((t, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-3 py-3">
              <span>
                {t.occurredOn} · {t.category}
              </span>
              <span className="num">{fmt(t.amountMinor)}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <details className="border-t py-5">
        <summary className="cursor-pointer font-medium">Exact comparison data</summary>
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Scrollable data table"
        >
          <table className="mt-4 w-full text-left text-sm">
            <caption className="sr-only">Category spending comparison</caption>
            <thead>
              <tr>
                <th className="py-3">Category</th>
                <th>Current</th>
                <th>Earlier</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {data.categories.map((c) => (
                <tr key={c.category} className="border-t">
                  <th className="py-3 font-normal">{c.category}</th>
                  <td>{fmt(c.current)}</td>
                  <td>{fmt(c.previous)}</td>
                  <td>{fmt(c.change)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="mt-6 w-full text-left text-sm">
            <caption>Cumulative values</caption>
            <thead>
              <tr>
                <th>Day</th>
                <th>Current</th>
                <th>Earlier</th>
              </tr>
            </thead>
            <tbody>
              {data.pace.map((p) => (
                <tr key={p.day}>
                  <th className="py-2 font-normal">{p.day}</th>
                  <td>{p.current === null ? "—" : fmt(p.current)}</td>
                  <td>{p.previous === null ? "—" : fmt(p.previous)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
