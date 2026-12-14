import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  estimateTax,
  advanceTaxPlan,
  TAX_SOURCE,
  LEGAL_GUIDANCE,
  LEGAL_SOURCES,
  type TaxInput,
} from "@/features/tax/service";
import { savePlanning } from "@/features/planning/functions";
import { payloadSchema } from "@/features/planning/schema";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { planningQuery } from "@/features/planning/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { financialHead, loadPlanning } from "@/shared/financial-page";
import { PageError } from "@/shared/components/NavigationStatus";
import { toMinor, fromMinor, formatMoney } from "@/shared/money";
import { toISODate } from "@/shared/dates";
import { useOffline } from "@/core/offline/OfflineProvider";
import { toast } from "sonner";
import { useDraft } from "@/shared/components/DraftProvider";
export const Route = createFileRoute("/_authenticated/tax")({
  head: () =>
    financialHead(
      "Tax scenarios",
      "Versioned Indian tax estimates and lawful wealth-structuring guidance.",
    ),
  loader: ({ context }) => loadPlanning(context.queryClient),
  errorComponent: PageError,
  component: Tax,
});
const defaults: TaxInput = {
  salary: 0,
  other: 0,
  c80: 0,
  dSelf: 0,
  dParents: 0,
  parentsSenior: false,
  nps: 0,
  employerNps: 0,
  exemptions: 0,
  stcg: 0,
  ltcg: 0,
  year: "2025-26",
};
function Tax() {
  const [input, setInput] = useState(defaults),
    [name, setName] = useState("Tax scenario"),
    [busy, setBusy] = useState(false);
  const save = useServerFn(savePlanning),
    qc = useQueryClient(),
    { data: records } = useSuspenseQuery(planningQuery),
    { online } = useOffline();
  const { draft, setDraft } = useDraft();
  const [tds, setTds] = useState(0),
    [advanceRegime, setAdvanceRegime] = useState<"old" | "new">("new");
  const advanceResult = estimateTax(input, advanceRegime),
    advance = advanceResult.available ? advanceTaxPlan(advanceResult.total, tds, input.year) : null;
  const fields = {
    salary: "Gross salary / pension",
    other: "Other ordinary income",
    c80: "Eligible 80C investments",
    dSelf: "Eligible 80D · self/family under 60",
    dParents: "Eligible 80D · parents",
    nps: "Eligible additional personal NPS · 80CCD(1B)",
    employerNps: "Eligible employer NPS · self-verified limit",
    exemptions: "Eligible old-regime exemptions · self-verified",
    stcg: "Listed equity STCG · Section 111A",
    ltcg: "Listed equity LTCG · Section 112A",
  };
  return (
    <>
      <PageHeader title="Tax scenarios" subtitle="Educational estimates · INR · not a tax return" />
      <p className="mb-5 text-sm text-muted-foreground">
        Resident individual under 60 only. Listed equity gains with qualifying STT only; property,
        debt funds, loss set-off, foreign income, business income, senior exemptions and mixed
        capital-gains surcharge above ₹50 lakh are not covered. Ordinary-income surcharge includes
        marginal relief. Enter eligible deductions after verifying limits; employer NPS limits vary
        with salary basis and employer. Current-year rules must be verified separately.
      </p>
      {draft?.target === "tax" && (
        <div className="mb-5 border-y py-4">
          <p className="text-sm">
            Assistant draft ready · confirm the supplied assumptions, not a tax assessment.
          </p>
          <Button
            className="mt-3"
            variant="outline"
            onClick={() => {
              const proposed = draft.draft.inputs ?? {};
              setInput((v) => ({
                ...v,
                ...Object.fromEntries(
                  Object.keys(fields)
                    .filter((k) => proposed[k as keyof typeof proposed] !== undefined)
                    .map((k) => [k, toMinor(Number(proposed[k as keyof typeof proposed]), "INR")]),
                ),
              }));
              if (draft.draft.name) setName(draft.draft.name);
              setDraft(null);
            }}
          >
            Apply draft inputs
          </Button>
        </div>
      )}
      <Panel>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid gap-2 text-sm">
            Financial year
            <select
              className="min-h-11 rounded-md border bg-background px-3"
              value={input.year}
              onChange={(e) => setInput((v) => ({ ...v, year: e.target.value }))}
            >
              <option value="2025-26">2025–26 · verified / AY 2026–27</option>
              <option value="2026-27">2026–27 · not yet verified</option>
            </select>
          </label>
          {Object.entries(fields).map(([key, label]) => (
            <label key={key} className="grid gap-2 text-sm">
              {label}
              <Input
                type="number"
                min="0"
                step="0.01"
                value={fromMinor(Number(input[key as keyof TaxInput]) || 0, "INR")}
                onChange={(e) =>
                  setInput((v) => ({ ...v, [key]: toMinor(Number(e.target.value), "INR") }))
                }
              />
            </label>
          ))}
        </div>
        <label className="mt-4 flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={input.parentsSenior}
            onChange={(e) => setInput((v) => ({ ...v, parentsSenior: e.target.checked }))}
          />
          Parents qualify as senior citizens for 80D
        </label>
      </Panel>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["old", "new"] as const).map((regime) => {
          const result = estimateTax(input, regime);
          return (
            <Panel card key={regime}>
              <h2 className="text-xl font-semibold capitalize">{regime} regime</h2>
              {!result.available ? (
                <p className="mt-4 text-sm" role="status">
                  {result.reason}
                </p>
              ) : (
                <>
                  <p className="num mt-4 text-3xl font-semibold">
                    {formatMoney(result.total, "INR")}
                  </p>
                  <dl className="mt-4 space-y-3 text-sm">
                    {[
                      ["Normal taxable income", result.taxable],
                      ["Standard deduction", result.standard],
                      ["Other deductions", result.deductions],
                      ["Ordinary slab tax", result.normal],
                      ["Equity gains tax", result.special],
                      ["Rebate / relief", result.rebate],
                      ["Surcharge after relief", result.surcharge],
                      ["Surcharge marginal relief", result.marginalRelief],
                      ["4% cess", result.cess],
                    ].map(([label, value]) => (
                      <div key={label} className="flex flex-wrap justify-between gap-2">
                        <dt>{label}</dt>
                        <dd className="num">{formatMoney(Number(value), "INR")}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </Panel>
          );
        })}
      </div>
      <Panel>
        <h2 className="text-xl font-semibold">Save a scenario</h2>
        <label className="mt-3 grid max-w-sm gap-2 text-sm">
          Scenario name
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
        <Button
          className="mt-4"
          disabled={!online || busy}
          onClick={async () => {
            setBusy(true);
            try {
              const inputs = Object.fromEntries(
                Object.entries(input).map(([k, v]) => [k, typeof v === "boolean" ? Number(v) : v]),
              );
              await save({
                data: {
                  id: crypto.randomUUID(),
                  kind: "scenario",
                  payload: payloadSchema.parse({
                    name,
                    currency: "INR",
                    amountMinor: 0,
                    date: toISODate(new Date()),
                    inputs,
                    note: "tax",
                  }),
                },
              });
              await qc.invalidateQueries({ queryKey: planningQuery.queryKey });
              toast.success("Scenario saved");
            } catch {
              toast.error("Not saved. Inputs remain here; retry.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Save scenario
        </Button>
        <div className="mt-4 flex flex-wrap gap-2">
          {records
            .filter((r) => r.kind === "scenario" && r.payload.note === "tax")
            .map((r) => (
              <Button
                key={r.id}
                variant="outline"
                onClick={() => {
                  const v = r.payload.inputs;
                  setInput({
                    ...defaults,
                    ...Object.fromEntries(
                      Object.keys(defaults)
                        .filter((k) => k !== "parentsSenior")
                        .map((k) => [k, v[k] ?? defaults[k as keyof TaxInput]]),
                    ),
                    parentsSenior: Boolean(v["parentsSenior"]),
                  });
                  setName(r.payload.name);
                }}
              >
                {r.payload.name}
              </Button>
            ))}
        </div>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Advance tax dates</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="grid gap-2 text-sm">
            Advance-tax regime
            <select
              className="min-h-11 rounded-md border bg-background px-3"
              value={advanceRegime}
              onChange={(e) => setAdvanceRegime(e.target.value === "old" ? "old" : "new")}
            >
              <option value="new">New</option>
              <option value="old">Old</option>
            </select>
          </label>
          <label className="grid gap-2 text-sm">
            Expected TDS / TCS credit · INR
            <Input
              type="number"
              min="0"
              step="0.01"
              value={fromMinor(tds, "INR")}
              onChange={(e) => setTds(Math.max(0, toMinor(Number(e.target.value), "INR")))}
            />
          </label>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Generally applicable when estimated tax after TDS is ₹10,000 or more, subject to
          exceptions. Cumulative targets are not filing advice and do not subtract advance
          installments already paid.
        </p>
        {advance ? (
          <>
            <p className="num mt-4">
              Remaining estimated liability: {formatMoney(advance.remaining, "INR")} ·{" "}
              {advance.required
                ? "Advance tax may apply"
                : "Below the general advance-tax threshold"}
            </p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-4">
              {advance.installments.map((d) => (
                <li key={d.date} className="border-l-2 border-primary pl-3">
                  <p>{d.date}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{d.cumulative}% cumulative</p>
                  <p className="num mt-2 text-sm">{formatMoney(d.amountMinor, "INR")}</p>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-4 text-sm">Advance amounts unavailable for these unsupported inputs.</p>
        )}
        <a
          className="mt-4 inline-block text-sm text-primary underline"
          href={TAX_SOURCE}
          target="_blank"
          rel="noreferrer"
        >
          Income Tax Department · rules source
        </a>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">
          Lawful wealth structuring · historical rule context
        </h2>
        <ul className="mt-4 space-y-4 text-sm text-muted-foreground">
          {LEGAL_GUIDANCE.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          {Object.entries(LEGAL_SOURCES).map(([name, url]) => (
            <a
              key={name}
              className="text-primary underline"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              {name} · official source
            </a>
          ))}
        </div>
        <p className="mt-4 text-sm">
          Educational guidance only, not legal/tax representation. Have a qualified adviser review
          transfers, entity structures and applicable-year legislation.
        </p>
      </Panel>
    </>
  );
}
