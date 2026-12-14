import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState, useTransition } from "react";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { RecordEditor } from "@/features/planning/components/RecordEditor";
import { getWealthReport } from "@/features/planning/wealth.functions";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { financialHead, loadPlanning } from "@/shared/financial-page";
import { requireSavedData } from "@/shared/query-loading";
import { PageError } from "@/shared/components/NavigationStatus";
import { formatMoney, fromMinor } from "@/shared/money";
import { RANGES, type RangeKey, toISODate } from "@/shared/dates";
import { useOffline } from "@/core/offline/OfflineProvider";
const query = (range: RangeKey, custom: { from: string; to: string } | null = null) =>
  queryOptions({
    queryKey: ["money", "wealth", range, custom],
    queryFn: () => getWealthReport({ data: { range, ...(custom ?? {}) } }),
  });
export const Route = createFileRoute("/_authenticated/wealth")({
  head: () =>
    financialHead(
      "Wealth",
      "Dated account balances, assets, liabilities, portfolio values and received income sources.",
    ),
  loader: async ({ context }) => {
    const q = query("ALL");
    requireSavedData(context.queryClient, q.queryKey);
    await Promise.all([loadPlanning(context.queryClient), context.queryClient.ensureQueryData(q)]);
  },
  errorComponent: PageError,
  component: Wealth,
});
function Wealth() {
  const [range, setRange] = useState<RangeKey>("ALL"),
    [custom, setCustom] = useState<{ from: string; to: string } | null>(null),
    [dates, setDates] = useState({
      from: `${toISODate(new Date()).slice(0, 7)}-01`,
      to: toISODate(new Date()),
    }),
    [pending, transition] = useTransition();
  const { online } = useOffline(),
    { data } = useSuspenseQuery(query(range, custom)),
    last = data.trend.at(-1),
    fmt = (n: number) => formatMoney(n, data.baseCurrency);
  return (
    <>
      <PageHeader
        title="Wealth"
        subtitle={`${data.from ?? "First recorded date"} – ${data.to} · ${data.baseCurrency}`}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {RANGES.map((r) => (
          <Button
            key={r}
            variant={range === r && !custom ? "default" : "outline"}
            disabled={!online || pending}
            onClick={() =>
              transition(() => {
                setCustom(null);
                setRange(r);
              })
            }
          >
            {r === "ALL" ? "All time" : r}
          </Button>
        ))}
      </div>
      <form
        className="mb-5 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          transition(() => setCustom(dates));
        }}
      >
        <label className="grid gap-2 text-sm">
          Wealth from
          <Input
            type="date"
            required
            max={dates.to}
            value={dates.from}
            onChange={(e) => setDates((v) => ({ ...v, from: e.target.value }))}
          />
        </label>
        <label className="grid gap-2 text-sm">
          Wealth to
          <Input
            type="date"
            required
            min={dates.from}
            value={dates.to}
            onChange={(e) => setDates((v) => ({ ...v, to: e.target.value }))}
          />
        </label>
        <Button disabled={!online || pending} variant="outline">
          Apply wealth dates
        </Button>
      </form>
      <p className="mb-5 text-sm text-muted-foreground">
        Accounts start at their recorded creation date and use acknowledged income/expense entries.
        Manual valuations carry forward, never backward. Avoid recording the same account or holding
        twice. FX: {data.rates.source} · {data.rates.date || "Base currency only"}
        {data.rates.stale ? " · Stale rates" : ""}.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Net worth", last?.net ?? 0],
          ["Accounts", last?.accounts ?? 0],
          ["Assets + portfolio", last?.assets ?? 0],
          ["Liabilities", last?.liabilities ?? 0],
        ].map(([label, value]) => (
          <Panel card key={label}>
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="num mt-3 break-words text-2xl font-semibold">{fmt(Number(value))}</p>
          </Panel>
        ))}
      </div>
      <Panel>
        <h2 className="text-xl font-semibold">Net-worth history</h2>
        <div className="mt-5 h-64">
          <ResponsiveContainer>
            <LineChart
              accessibilityLayer
              data={data.trend.map((t) => ({ ...t, net: fromMinor(t.net, data.baseCurrency) }))}
            >
              <CartesianGrid stroke="var(--border)" />
              <XAxis dataKey="date" stroke="var(--muted-foreground)" />
              <YAxis stroke="var(--muted-foreground)" />
              <Tooltip />
              <Line
                name="Net worth"
                dataKey="net"
                stroke="var(--primary)"
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <details className="mt-4">
          <summary>Exact net-worth values</summary>
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Scrollable data table"
          >
            <table className="mt-3 w-full text-left text-sm">
              <caption className="sr-only">Dated balances and net worth</caption>
              <thead>
                <tr>
                  {["Date", "Accounts", "Assets", "Liabilities", "Net worth"].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.trend.map((t) => (
                  <tr key={t.date}>
                    <th className="py-2 font-normal">{t.date}</th>
                    {[t.accounts, t.assets, t.liabilities, t.net].map((n, i) => (
                      <td className="num" key={i}>
                        {fmt(n)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Received income by source</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Only received income in the selected dates, grouped by transaction category; expected
          income is separate.
        </p>
        <ul className="mt-4 divide-y">
          {data.income.map((i) => (
            <li key={i.source} className="flex justify-between gap-3 py-3">
              <span>{i.source}</span>
              <span className="num">{fmt(i.amountMinor)}</span>
            </li>
          ))}
        </ul>
        {!data.income.length && (
          <p className="mt-4 text-sm">No received income recorded in these dates.</p>
        )}
      </Panel>
      <RecordEditor kind="asset" title="Other assets" />
      <RecordEditor kind="liability" title="Liabilities" />
      <RecordEditor kind="income-source" title="Income sources">
        <p className="mt-2 text-sm text-muted-foreground">
          Expected income does not change your accounts. Log received income in Transactions.
        </p>
      </RecordEditor>
    </>
  );
}
