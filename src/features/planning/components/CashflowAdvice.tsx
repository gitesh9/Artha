import { useState } from "react";
import { Panel } from "@/shared/components/PageHeader";
import { formatMoney, minorFactor } from "@/shared/money";
import { useSuspenseQuery } from "@tanstack/react-query";
import { cashflowQuery } from "../queries";
import { useOffline } from "@/core/offline/OfflineProvider";
export function CashflowAdvice() {
  const { data: advice } = useSuspenseQuery(cashflowQuery),
    { entries } = useOffline();
  const [emergency, setEmergency] = useState(0),
    currency = advice.baseCurrency,
    fmt = (value: number) => formatMoney(value, currency);
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Cash reserves & savings</h2>
        <span className="text-sm text-muted-foreground">
          {currency} · {advice.accountCount} accounts
        </span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        All accounts converted to {currency}, not just your salary account. FX:{" "}
        {advice.rates.source} · {advice.rates.date || "same currency"}
        {advice.rates.stale ? " · stale rates" : ""}. Cross-currency transfers need the actual
        received amount.
      </p>
      <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Recorded balance", advice.balance],
          ["Due / overdue + next 30 days", advice.obligations],
          ["15-day spending buffer", advice.buffer],
          ["Unallocated surplus", advice.surplus],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="num mt-2 font-semibold">{fmt(Number(value))}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-sm">
        {entries.length > 0
          ? "Pending local entries are excluded. Sync them before relying on a savings-transfer amount."
          : advice.missingHistory
            ? "No spending history in the last 30 days. A safe savings-transfer amount cannot be inferred."
            : advice.suggestTransfer
              ? `Surplus exceeds ₹10,000; consider earmarking up to ${fmt(advice.surplus)} for savings after checking unrecorded bills and your emergency fund.`
              : "Keep cash for near-term obligations before moving money to savings."}
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Buffer = last 30 days of recorded expenses ÷ 30 × 15. This is guidance, not a payment or
        transfer.
      </p>
      {advice.alerts.map((a) => (
        <p key={a.id} className="mt-3 border-l-2 border-warning pl-3 text-sm">
          {a.name} due {a.date}: {a.account} is short by {fmt(a.shortfall)}.
          {a.alternatives.length
            ? ` Consider a transfer from ${a.alternatives.join(" or ")} before the debit.`
            : " No same-currency account covers the shortfall."}
        </p>
      ))}
      <label className="mt-5 grid max-w-sm gap-2 text-sm">
        Emergency savings earmarked · {currency}
        <input
          className="min-h-11 rounded-md border bg-background px-3"
          type="number"
          min="0"
          step="0.01"
          value={emergency}
          onChange={(e) => setEmergency(Number(e.target.value))}
        />
      </label>
      <p className="mt-2 text-sm">
        Recorded-spending target: {fmt(advice.emergencyMin)} – {fmt(advice.emergencyMax)} (3–6
        months).{" "}
        {emergency * minorFactor(currency) < advice.emergencyMin
          ? "Prioritise accessible, low-risk emergency savings before long-term SIPs."
          : "Your entered reserve covers the lower target; review risk and upcoming goals before investing."}
      </p>
    </Panel>
  );
}
