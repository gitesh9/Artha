import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useSuspenseQuery } from "@tanstack/react-query";
import { askAssistant } from "@/features/assistant/functions";
import type { AssistantResult } from "@/features/assistant/service";
import { listAccounts } from "@/features/accounts/functions";
import { useDraft } from "@/shared/components/DraftProvider";
import { enqueueEntry } from "@/core/offline/storage";
import { useOffline } from "@/core/offline/OfflineProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { financialHead } from "@/shared/financial-page";
import { PageError } from "@/shared/components/NavigationStatus";
import { requireSavedData } from "@/shared/query-loading";
import { toISODate } from "@/shared/dates";
import { toast } from "sonner";
const aq = { queryKey: ["accounts"], queryFn: () => listAccounts() };
const destinations = {
  budgets: "/budgets",
  goals: "/goals",
  import: "/import",
  tax: "/tax",
  planner: "/planner",
  portfolio: "/portfolio",
  wealth: "/wealth",
  bills: "/bills",
  insights: "/insights",
} as const;
export const Route = createFileRoute("/_authenticated/assistant")({
  head: () =>
    financialHead(
      "Assistant",
      "Consent-based OpenRouter guidance with confirmed expense proposals and app workflows.",
    ),
  loader: ({ context }) => {
    requireSavedData(context.queryClient, aq.queryKey);
    return context.queryClient.ensureQueryData(aq);
  },
  errorComponent: PageError,
  component: Assistant,
});
function Assistant() {
  const { data: accounts } = useSuspenseQuery(aq),
    { user } = Route.useRouteContext(),
    { online } = useOffline();
  const ask = useServerFn(askAssistant),
    navigate = useNavigate(),
    { setDraft } = useDraft();
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]),
    [input, setInput] = useState(""),
    [consent, setConsent] = useState(false),
    [includeReport, setReport] = useState(false),
    [month, setMonth] = useState(toISODate(new Date()).slice(0, 7)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [result, setResult] = useState<AssistantResult | null>(null),
    [accountId, setAccount] = useState(accounts[0]?.id ?? ""),
    [confirmed, setConfirmed] = useState(false);
  async function send(content = input) {
    if (!content.trim() || !consent || busy || !online) return;
    setBusy(true);
    setError("");
    setResult(null);
    setConfirmed(false);
    const next = [...messages, { role: "user" as const, content }].slice(-12);
    try {
      const response = await ask({ data: { messages: next, consent: true, includeReport, month } });
      setMessages([...next, { role: "assistant", content: response.answer }]);
      setInput("");
      setResult(response);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "No answer available. Your message and financial records are unchanged; retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Assistant"
        subtitle="Your OpenRouter connection · advice, not automatic money changes"
      />
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <section>
          <div className="min-h-48 space-y-6 border-y py-6">
            {messages.length === 0 ? (
              <div>
                <h2 className="text-2xl font-semibold">What would you like to understand?</h2>
                <p className="mt-3 text-muted-foreground">
                  Your spending, a savings goal, an app workflow or a monthly review.
                </p>
              </div>
            ) : (
              messages.map((m, i) => (
                <div key={i} className={m.role === "user" ? "border-l-2 border-primary pl-4" : ""}>
                  <p className="text-xs uppercase text-muted-foreground">
                    {m.role === "user" ? "You" : "Artha"}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">
                    {m.content}
                  </p>
                </div>
              ))
            )}
            {busy && <p role="status">Waiting for OpenRouter…</p>}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <form
            className="mt-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label className="grid gap-2 text-sm">
              Message
              <textarea
                className="min-h-28 rounded-md border bg-background p-3"
                required
                maxLength={6000}
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-3">
              <Button disabled={!consent || !online || busy}>Send</Button>
              <Button
                variant="outline"
                type="button"
                disabled={!consent || !includeReport || busy || !online}
                onClick={() =>
                  void send(
                    `Review my recorded finances for ${month}. Explain spending, savings and missing information; do not invent investments.`,
                  )
                }
              >
                Monthly report
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setMessages([]);
                  setResult(null);
                  setInput("");
                }}
              >
                Clear conversation
              </Button>
            </div>
          </form>
        </section>
        <aside>
          <Panel>
            <h2 className="text-lg font-semibold">Data consent</h2>
            <label className="mt-4 flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Send my messages to OpenRouter and its selected model provider.
            </label>
            <label className="mt-4 flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={includeReport}
                onChange={(e) => setReport(e.target.checked)}
              />
              Allow the assistant to read this month's recorded report.
            </label>
            <label className="mt-4 grid gap-2 text-sm">
              Report month
              <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </label>
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
              Conversations stay in this tab and disappear on leaving. No key is sent to your
              browser. Model calls may cost money. No statements or complete database are sent
              automatically.
            </p>
          </Panel>
        </aside>
      </div>
      {result?.navigation && (
        <Panel>
          <h2 className="text-xl font-semibold">
            Proposed destination · {result.navigation.target}
          </h2>
          <p className="mt-3 text-sm">
            {Object.entries(result.navigation.draft)
              .map(([k, v]) => `${k}: ${v}`)
              .join(" · ") || "No form values proposed."}
          </p>
          <Button
            className="mt-4"
            onClick={() => {
              const nav = result.navigation;
              if (!nav) return;
              setDraft(nav);
              void navigate({ to: destinations[nav.target] });
            }}
          >
            Open suggested page and draft
          </Button>
        </Panel>
      )}
      {result?.proposal && (
        <Panel>
          <h2 className="text-xl font-semibold">Review proposed entry</h2>
          <p className="mt-3 text-sm">
            {result.proposal.date} · {result.proposal.kind} · {result.proposal.amount} ·{" "}
            {result.proposal.category} · {result.proposal.note}
          </p>
          <label className="mt-4 grid max-w-sm gap-2 text-sm">
            Account and currency
            <select
              className="min-h-11 rounded-md border bg-background px-3"
              value={accountId}
              onChange={(e) => setAccount(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.currency}
                </option>
              ))}
            </select>
          </label>
          <Button
            className="mt-4"
            disabled={!accountId || confirmed || busy}
            onClick={async () => {
              const p = result.proposal,
                account = accounts.find((a) => a.id === accountId);
              if (!p || !account) return;
              setBusy(true);
              try {
                await enqueueEntry(user.id, {
                  data: {
                    clientId: crypto.randomUUID(),
                    accountId,
                    amount: p.amount,
                    kind: p.kind,
                    category: p.category,
                    note: p.note,
                    occurredOn: p.date,
                  },
                  currency: account.currency,
                  createdAt: Date.now(),
                });
                setConfirmed(true);
                toast.success("Confirmed entry saved encrypted; sync acknowledgement follows.");
              } catch {
                toast.error("Not saved. Review retained; retry.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmed ? "Saved on this device" : "Confirm and save this entry"}
          </Button>
        </Panel>
      )}
    </>
  );
}
