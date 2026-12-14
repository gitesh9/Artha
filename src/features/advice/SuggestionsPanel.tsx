import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useOffline } from "@/core/offline/OfflineProvider";
import { Panel } from "@/shared/components/PageHeader";
import { formatMoney } from "@/shared/money";
import { explainPlan } from "./functions";
import { planQuery } from "./queries";
import { APPETITES, type Appetite } from "./rules";

const signed = (value: number | null) =>
  value === null ? "—" : `${value > 0 ? "+" : ""}${value}%`;

export function SuggestionsPanel() {
  const [appetite, setAppetite] = useState<Appetite>("balanced");
  const { data: plan, isPending, isError } = useQuery(planQuery(appetite));
  const { online } = useOffline();
  const explain = useServerFn(explainPlan);
  const [explanation, setExplanation] = useState<{ for: Appetite; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const money = (n: number) => formatMoney(n, plan?.baseCurrency ?? "INR");

  return (
    <>
      <Panel>
        <h2 className="text-xl font-semibold">What to do with spare money</h2>
        <label className="mt-4 grid max-w-sm gap-2 text-sm">
          How much ups and downs can you accept with long-term money?
          <select
            className="min-h-11 rounded-md border bg-background px-3"
            value={appetite}
            onChange={(e) => setAppetite(e.target.value as Appetite)}
          >
            {Object.entries(APPETITES).map(([key, value]) => (
              <option key={key} value={key}>
                {value.label} · {value.shares}% of long-term money in shares
              </option>
            ))}
          </select>
        </label>
        {isPending && (
          <p role="status" className="mt-4 text-sm text-muted-foreground">
            {online ? "Working out your plan…" : "Connect once to load suggestions."}
          </p>
        )}
        {isError && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            Suggestions could not be worked out. Nothing has been changed; try again later.
          </p>
        )}
        {plan && (
          <>
            <p className="mt-4 text-sm text-muted-foreground">
              Spare as of {plan.asOf}, after scheduled payments and a 15-day spending buffer
              {plan.ratesStale ? " · exchange rates are old" : ""}
            </p>
            <p className="num mt-1 text-3xl font-semibold">{money(plan.surplus)}</p>
            {plan.warnings.map((warning) => (
              <p key={warning} className="mt-3 text-sm text-warning">
                {warning}
              </p>
            ))}
            {plan.blocked && <p className="mt-4 text-sm">{plan.blocked}</p>}
            <ol className="mt-4 divide-y">
              {plan.steps.map((step, i) => (
                <li key={`${step.key}-${step.title}-${i}`} className="py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-semibold">
                      {i + 1}. {step.title}
                    </h3>
                    <span className="num font-semibold">{money(step.amount)}</span>
                  </div>
                  <p className="mt-1 text-sm">{step.where}</p>
                  <ul className="mt-1 text-sm text-muted-foreground">
                    {step.why.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
            <Button
              variant="outline"
              disabled={!online || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await explain({ data: { appetite } });
                  setExplanation({ for: appetite, text: result.text });
                } catch (e) {
                  setExplanation({
                    for: appetite,
                    text: e instanceof Error ? e.message : "No explanation is available.",
                  });
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Explaining…" : "Explain in plain words"}
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">
              This sends the amounts and reasons above to an AI service (OpenRouter). Goal names,
              account names and transactions are not sent.
            </p>
            {explanation?.for === appetite && (
              <p role="status" className="mt-3 text-sm whitespace-pre-line">
                {explanation.text}
              </p>
            )}
            <p className="mt-4 text-xs text-muted-foreground">
              General guidance from fixed rules, not advice from a registered adviser. Investments
              can lose value.
            </p>
          </>
        )}
      </Panel>
      {plan && (
        <Panel>
          <h2 className="text-xl font-semibold">How the market has behaved</h2>
          {plan.yardsticks.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Market prices are unavailable right now. The amounts above do not depend on them.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="Market">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr>
                    {["Kind", "1 year", "3 years, per year", "Worst fall in 3 years", "As of"].map(
                      (h) => (
                        <th key={h} className="py-2 pr-3">
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {plan.yardsticks.map((y) => (
                    <tr key={y.key} className="border-t">
                      <th scope="row" className="py-2 pr-3 font-medium">
                        {y.label}
                        <span className="block text-xs font-normal text-muted-foreground">
                          Measured by {y.fund}
                        </span>
                      </th>
                      <td className="num pr-3">{signed(y.oneYear)}</td>
                      <td className="num pr-3">{signed(y.threeYearPerYear)}</td>
                      <td className="num pr-3">{y.worstFall ? `−${y.worstFall}%` : "0%"}</td>
                      <td className="num">{y.date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Daily fund prices from AMFI via mfapi.in. Past results do not predict future ones. The
            funds are measuring sticks, not recommendations.
          </p>
        </Panel>
      )}
    </>
  );
}
