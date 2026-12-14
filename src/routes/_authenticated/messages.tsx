import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOffline } from "@/core/offline/OfflineProvider";
import { enqueueEntries } from "@/core/offline/storage";
import { listAccounts } from "@/features/accounts/functions";
import { createSmsKey, finishMessage, removeSmsKey } from "@/features/sms/functions";
import { messagesQuery } from "@/features/sms/queries";
import type { Waiting } from "@/features/sms/repository";
import { PhoneSetup } from "@/features/sms/PhoneSetup";
import { recordedQuery, recentRecordedQuery } from "@/features/transactions/queries";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/shared/categories";
import { PageError } from "@/shared/components/NavigationStatus";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { financialHead } from "@/shared/financial-page";
import { toMinor } from "@/shared/money";

export const Route = createFileRoute("/_authenticated/messages")({
  head: () => financialHead("Bank messages", "Review entries read from your bank's messages."),
  errorComponent: PageError,
  component: Messages,
});

function Messages() {
  const { data, isPending, isError } = useQuery({ ...messagesQuery, refetchOnMount: "always" });
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => listAccounts(),
  });
  const { records, online } = useOffline();
  const queued = new Set(records.map((r) => r.data.clientId));
  const waiting = (data?.waiting ?? []).filter((m) => !queued.has(m.clientId));
  const dates = waiting.map((m) => m.date).sort();
  const { data: existing = [] } = useQuery(
    online && dates.length
      ? recordedQuery(dates[0]!, dates.at(-1)!)
      : { ...recentRecordedQuery(), enabled: online },
  );

  return (
    <>
      <PageHeader
        title="Bank messages"
        subtitle="Nothing is saved to your accounts until you confirm it"
      />
      <Panel>
        <h2 className="text-xl font-semibold">To review · {waiting.length}</h2>
        {accounts.length === 0 && (
          <p className="mt-3 text-sm">
            Add an account first.{" "}
            <Link to="/accounts" className="text-primary underline">
              Accounts
            </Link>
          </p>
        )}
        {isPending && (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            {online ? "Loading messages…" : "Connect to fetch new messages."}
          </p>
        )}
        {isError && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            Messages could not be loaded. Try again when connected.
          </p>
        )}
        {data && waiting.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">No messages are waiting.</p>
        )}
        <ul className="mt-2 divide-y">
          {waiting.map((message) => (
            <Review
              key={message.id}
              message={message}
              accounts={accounts}
              recorded={existing.some(
                (t) =>
                  t.kind === message.kind &&
                  t.occurredOn === message.date &&
                  t.amountMinor === toMinor(message.amount, t.currency),
              )}
            />
          ))}
        </ul>
      </Panel>
      <Connection connected={data?.connected ?? false} />
    </>
  );
}

function Review({
  message,
  accounts,
  recorded,
}: {
  message: Waiting;
  accounts: { id: string; name: string; currency: string }[];
  recorded: boolean;
}) {
  const { user } = Route.useRouteContext();
  const { online } = useOffline();
  const qc = useQueryClient();
  const finish = useServerFn(finishMessage);
  const suggested = accounts.find((a) => message.last4 && a.name.includes(message.last4));
  const [accountId, setAccount] = useState("");
  const [amount, setAmount] = useState(String(message.amount));
  const [kind, setKind] = useState(message.kind);
  const [category, setCategory] = useState(message.category);
  const [date, setDate] = useState(message.date);
  const [busy, setBusy] = useState(false);
  const account = accounts.find((a) => a.id === accountId) ?? suggested ?? accounts[0];
  const categories: readonly string[] = kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const value = Number(amount);
  const select = "min-h-11 rounded-md border bg-background px-3";

  async function done() {
    await finish({ data: { id: message.id } });
    await qc.invalidateQueries({ queryKey: messagesQuery.queryKey });
  }
  async function add() {
    if (!account) return;
    setBusy(true);
    try {
      // The id came with the message, so a repeated tap cannot add it twice.
      await enqueueEntries(user.id, [
        {
          data: {
            clientId: message.clientId,
            accountId: account.id,
            amount: value,
            kind,
            category: categories.includes(category) ? category : "Other",
            note: message.note,
            occurredOn: date,
          },
          currency: account.currency,
          createdAt: Date.now(),
        },
      ]);
      toast.success("Saved. It will sync to your account.");
      await done().catch(() => {});
    } catch {
      toast.error("Not saved. The message is still here.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="py-5">
      <p className="text-sm break-words">{message.note}</p>
      {recorded && (
        <p className="mt-1 text-sm text-warning">
          An entry with this amount and date already exists.
        </p>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="grid gap-1 text-xs text-muted-foreground">
          Amount
          <Input
            type="number"
            min="0.01"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Type
          <select
            className={select}
            value={kind}
            onChange={(e) => setKind(e.target.value === "income" ? "income" : "expense")}
          >
            <option value="expense">expense</option>
            <option value="income">income</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Category
          <select
            className={select}
            value={categories.includes(category) ? category : "Other"}
            onChange={(e) => setCategory(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Account
          <select
            className={select}
            value={account?.id ?? ""}
            onChange={(e) => setAccount(e.target.value)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Date
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button disabled={busy || !account || !date || !(value > 0)} onClick={() => void add()}>
          Add entry
        </Button>
        <Button
          variant="outline"
          disabled={busy || !online}
          onClick={() => void done().catch(() => toast.error("Could not dismiss. Try again."))}
        >
          Dismiss
        </Button>
      </div>
    </li>
  );
}

function Connection({ connected }: { connected: boolean }) {
  const qc = useQueryClient();
  const { online } = useOffline();
  const create = useServerFn(createSmsKey);
  const remove = useServerFn(removeSmsKey);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
      await qc.invalidateQueries({ queryKey: messagesQuery.queryKey });
    } catch {
      toast.error("That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel>
      <h2 className="text-xl font-semibold">Connect your phone</h2>
      <p className="mt-3 text-sm text-muted-foreground">
        Your phone sends bank messages to this app using a private key. The key can only add to the
        list above. {connected ? "A key is active." : "No key yet."}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          disabled={!online || busy}
          onClick={() => void run(async () => setKey((await create()).key))}
        >
          {connected ? "Replace key" : "Create key"}
        </Button>
        {connected && (
          <Button
            variant="outline"
            disabled={!online || busy}
            onClick={() =>
              void run(async () => {
                await remove();
                setKey("");
              })
            }
          >
            Turn off
          </Button>
        )}
      </div>
      {key && (
        <div className="mt-4">
          <p className="text-sm">
            Copy this now; it is not shown again. Replacing it disconnects the old one.
          </p>
          <code className="mt-2 block rounded-md border p-3 text-xs break-all select-all">
            {key}
          </code>
        </div>
      )}
      <PhoneSetup />
    </Panel>
  );
}
