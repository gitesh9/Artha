import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { safeSurplus, goalPlan, sip, health } from "@/features/planning/service";
import { planningQuery } from "@/features/planning/queries";
import { LEGAL_GUIDANCE } from "@/features/tax/service";
import { Input } from "@/components/ui/input";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { financialHead, loadPlanning } from "@/shared/financial-page";
import { PageError } from "@/shared/components/NavigationStatus";
import { formatMoney, toMinor, fromMinor } from "@/shared/money";
import { Button } from "@/components/ui/button";
import { useServerFn } from "@tanstack/react-start";
import { savePlanning } from "@/features/planning/functions";
import { payloadSchema } from "@/features/planning/schema";
import { useOffline } from "@/core/offline/OfflineProvider";
import { useDraft } from "@/shared/components/DraftProvider";
import { toISODate } from "@/shared/dates";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { accessQuery } from "@/features/advice/queries";
import { SuggestionsPanel } from "@/features/advice/SuggestionsPanel";
export const Route = createFileRoute("/_authenticated/planner")({
  head: () =>
    financialHead(
      "Planning lab",
      "Safe-to-invest surplus, goal budgets, SIP scenarios and transparent money health.",
    ),
  loader: ({ context }) => loadPlanning(context.queryClient),
  errorComponent: PageError,
  component: PlannerGate,
});
function PlannerGate() {
  const { data: access, isError } = useQuery(accessQuery);
  if (access?.allowed) return <Planner />;
  return (
    <>
      <PageHeader title="Planning lab" subtitle="Available to invited accounts" />
      <Panel>
        {!access ? (
          <p role="status" className="text-sm text-muted-foreground">
            {isError
              ? "Access could not be checked. Try again when connected."
              : "Checking access…"}
          </p>
        ) : (
          <>
            <p className="text-sm">
              Planning isn't enabled for your account. To get it, send this access ID to the person
              who runs this app:
            </p>
            <p className="num mt-3 font-semibold break-all select-all">{access.id}</p>
          </>
        )}
      </Panel>
    </>
  );
}
function Planner() {
  const { data: records } = useSuspenseQuery(planningQuery);
  const [v, setV] = useState({
    liquid: 0,
    emergency: 0,
    income: 0,
    expenses: 0,
    buffer: 0,
    cost: 0,
    saved: 0,
    months: 12,
    sip: 0,
    years: 10,
    returns: 8,
  });
  const [purpose, setPurpose] = useState("Car");
  const [scenarioName, setScenarioName] = useState("My planning forecast"),
    [busy, setBusy] = useState(false);
  const { online } = useOffline(),
    { draft, setDraft } = useDraft(),
    qc = useQueryClient(),
    save = useServerFn(savePlanning);
  const moneyKeys = ["liquid", "emergency", "income", "expenses", "buffer", "cost", "saved", "sip"];
  const upcoming = records.filter(
      (r) =>
        r.kind === "bill" &&
        !r.payload.paid &&
        r.payload.currency === "INR" &&
        Date.parse(r.payload.date) <= Date.now() + 30 * 86400000,
    ),
    bills = upcoming
      .filter((r) => r.payload.subtype !== "emi")
      .reduce((s, r) => s + r.payload.amountMinor, 0),
    emis = upcoming
      .filter((r) => r.payload.subtype === "emi")
      .reduce((s, r) => s + r.payload.amountMinor, 0);
  const m = (n: number) => toMinor(n, "INR"),
    fmt = (n: number) => formatMoney(n, "INR");
  const surplus = safeSurplus(m(v.liquid), bills, emis, m(v.emergency)),
    goal = goalPlan(m(v.cost), m(v.saved), v.months, m(v.income), m(v.expenses), m(v.buffer)),
    investment = sip(m(v.sip), v.years, v.returns),
    score = health(
      m(v.income),
      m(v.expenses),
      m(v.emergency),
      m(v.expenses),
      bills + emis,
      m(v.liquid),
    );
  const field = (key: keyof typeof v, label: string, min = 0, max = 100000000) => (
    <label className="grid gap-2 text-sm">
      {label}
      <Input
        type="number"
        min={min}
        max={max}
        step={key === "months" || key === "years" ? "1" : "0.01"}
        value={v[key]}
        onChange={(e) =>
          setV((old) => ({ ...old, [key]: Math.max(min, Math.min(max, Number(e.target.value))) }))
        }
      />
    </label>
  );
  return (
    <>
      <PageHeader title="Planning lab" subtitle="What-if scenarios · INR · assumptions are yours" />
      <SuggestionsPanel />
      {draft?.target === "planner" && (
        <div className="mb-5 border-y py-4">
          <p className="text-sm">Assistant assumptions ready for review.</p>
          <Button
            className="mt-3"
            variant="outline"
            onClick={() => {
              const inputs = draft.draft.inputs ?? {};
              setV((old) => ({
                ...old,
                ...Object.fromEntries(
                  Object.keys(old)
                    .filter((k) => typeof inputs[k as keyof typeof inputs] === "number")
                    .map((k) => {
                      const value = Number(inputs[k as keyof typeof inputs]);
                      return [
                        k,
                        k === "years"
                          ? Math.max(1, Math.min(50, Math.floor(value)))
                          : k === "months"
                            ? Math.max(1, Math.min(600, Math.floor(value)))
                            : k === "returns"
                              ? Math.min(40, value)
                              : value,
                      ];
                    }),
                ),
              }));
              setDraft(null);
            }}
          >
            Apply draft inputs
          </Button>
        </div>
      )}
      <Panel>
        <h2 className="text-xl font-semibold">Safe-to-invest surplus</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {field("liquid", "Available liquid cash · exclude credit limits")}
          {field("emergency", "Emergency buffer to preserve")}
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-3">
          {[
            ["Upcoming bills · next 30 days", bills],
            ["Upcoming EMIs · next 30 days", emis],
            ["Available after reserves", surplus],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="num mt-2 text-2xl font-semibold">{fmt(Number(value))}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">
          Liquid cash minus recorded upcoming bills, EMIs and your emergency buffer. Excludes
          unrecorded commitments; foreign-currency bills are not included. This is not a
          recommendation to invest the full balance.
        </p>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Goal budget</h2>
        <label className="mt-4 grid max-w-sm gap-2 text-sm">
          Goal
          <select
            className="min-h-11 rounded-md border bg-background px-3"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
          >
            {["Car", "Trip", "Wedding", "Party", "Other"].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {field("cost", `${purpose} cost · your estimate`)}
          {field("saved", "Already saved")}
          {field("months", "Months until purchase", 1, 600)}
          {field("income", "Monthly take-home income")}
          {field("expenses", "Monthly essential + discretionary expenses")}
          {field("buffer", "Extra monthly savings buffer")}
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {[
            ["Required monthly allocation", goal.monthly],
            ["Affordable monthly allocation", goal.affordable],
            ["Remaining shortfall", goal.shortfall],
          ].map(([label, value]) => (
            <div key={label}>
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="num mt-2 text-xl font-semibold">{fmt(Number(value))}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 font-medium">
          {goal.feasible ? "Fits the stated monthly budget" : "Does not fit the stated timeline"}
          {goal.monthsNeeded !== null
            ? ` · ${goal.monthsNeeded} months at the affordable allocation`
            : " · No monthly surplus available"}
        </p>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">What-if SIP</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {field("sip", "Monthly investment")}
          {field("years", "Years", 1, 50)}
          {field("returns", "Assumed annual return (%)", 0, 40)}
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {[
            ["Invested", investment.invested],
            ["Illustrative value", investment.value],
            ["Illustrative growth", investment.gain],
          ].map(([label, value]) => (
            <div key={label}>
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="num mt-2 text-xl">{fmt(Number(value))}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          Beginning-of-month investments, monthly compounding at the chosen constant return. No tax,
          fees or inflation. Returns are not guaranteed.
        </p>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Money health</h2>
        {score ? (
          <>
            <p className="num mt-4 text-4xl font-semibold">{score.score} / 100</p>
            <dl className="mt-4 space-y-2 text-sm">
              <div>Savings: {score.saving}/40 · full points at 20% of income</div>
              <div>
                Emergency reserve: {score.buffer}/40 · full points at six months of stated expenses
              </div>
              <div>Upcoming-payment coverage: {score.coverage}/20</div>
            </dl>
          </>
        ) : (
          <p className="mt-4 text-muted-foreground">
            Enter income and monthly expenses to calculate these factors.
          </p>
        )}
        <p className="mt-4 text-sm text-muted-foreground">
          An illustrative planning score based on your inputs, not a credit score or assessment of
          suitability.
        </p>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Saved forecasts and what-if scenarios</h2>
        <label className="mt-4 grid max-w-sm gap-2 text-sm">
          Forecast name
          <Input
            value={scenarioName}
            maxLength={80}
            onChange={(e) => setScenarioName(e.target.value)}
          />
        </label>
        <Button
          className="mt-3"
          disabled={!online || busy}
          onClick={async () => {
            setBusy(true);
            try {
              const inputs = Object.fromEntries(
                Object.entries(v).map(([k, n]) => [k, moneyKeys.includes(k) ? m(n) : n]),
              );
              await save({
                data: {
                  id: crypto.randomUUID(),
                  kind: "forecast",
                  payload: payloadSchema.parse({
                    name: scenarioName,
                    currency: "INR",
                    amountMinor: 0,
                    date: toISODate(new Date()),
                    subtype: "other",
                    inputs: { ...inputs, purpose },
                    note: "planning",
                  }),
                },
              });
              await qc.invalidateQueries({ queryKey: planningQuery.queryKey });
              toast.success("Forecast assumptions saved");
            } catch {
              toast.error("Forecast not saved. Inputs remain here; retry.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Save these assumptions
        </Button>
        <div className="mt-4 flex flex-wrap gap-2">
          {records
            .filter((r) => r.kind === "forecast" && r.payload.note === "planning")
            .map((r) => (
              <Button
                key={r.id}
                variant="outline"
                onClick={() => {
                  setV((old) => ({
                    ...old,
                    ...Object.fromEntries(
                      Object.keys(old).map((k) => {
                        const n = Number(r.payload.inputs[k]);
                        const fallback = old[k as keyof typeof old];
                        return [
                          k,
                          Number.isFinite(n) && n >= 0
                            ? moneyKeys.includes(k)
                              ? fromMinor(n, "INR")
                              : k === "months"
                                ? Math.max(1, Math.min(600, n))
                                : k === "years"
                                  ? Math.max(1, Math.min(50, n))
                                  : Math.min(40, n)
                            : fallback,
                        ];
                      }),
                    ),
                  }));
                  setScenarioName(r.payload.name);
                  setPurpose(
                    ["Car", "Trip", "Wedding", "Party", "Other"].includes(
                      String(r.payload.inputs["purpose"]),
                    )
                      ? String(r.payload.inputs["purpose"])
                      : "Other",
                  );
                }}
              >
                {r.payload.name}
              </Button>
            ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          Saved assumptions are not future guarantees. Reopened surplus uses today's recorded unpaid
          bills.
        </p>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Before deploying surplus</h2>
        <p className="mt-3 text-sm text-muted-foreground">
          Prioritize required payments and reserves, assess investment risk and liquidity, and
          consult an adviser on tax/entity questions.
        </p>
        <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
          {LEGAL_GUIDANCE.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
