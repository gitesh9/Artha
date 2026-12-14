import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { enqueueEntry } from "@/core/offline/storage";
import { useOffline } from "@/core/offline/OfflineProvider";
import { formatMoney, fromMinor, minorFactor } from "@/shared/money";
import { toISODate } from "@/shared/dates";
import { invalidateMoney } from "@/shared/queries";
import { finishBill, savePlanning } from "../functions";
import { DEFAULT_PAYMENT_CHOICE, paymentShortfall } from "../cashflow-service";
import { pairedId } from "@/features/transactions/transfer-service";
import type { FinancialRecord } from "../schema";
import { toast } from "sonner";
type Account = { id: string; name: string; currency: string; balanceMinor: number };
export function BillPayment({
  bill,
  accounts,
  userId,
}: {
  bill: FinancialRecord;
  accounts: Account[];
  userId: string;
}) {
  const [open, setOpen] = useState(false),
    [choice, setChoice] = useState<string>(DEFAULT_PAYMENT_CHOICE),
    [accountId, setAccount] = useState(
      bill.payload.accountId ??
        accounts.find((a) => a.currency === bill.payload.currency)?.id ??
        "",
    ),
    [fundingId, setFunding] = useState(""),
    [date, setDate] = useState(toISODate(new Date())),
    [busy, setBusy] = useState(false),
    [penalty, setPenalty] = useState(0),
    [units, setUnits] = useState(0);
  const { records, entries, online } = useOffline(),
    qc = useQueryClient(),
    finish = useServerFn(finishBill),
    save = useServerFn(savePlanning);
  const p = bill.payload,
    account = accounts.find((a) => a.id === accountId),
    linked = accounts.find((a) => a.id === p.accountId),
    shortfall = paymentShortfall(linked?.balanceMinor ?? 0, p.amountMinor),
    entry = records.find((r) => r.data.clientId === bill.id);
  const reserved = entries
    .filter((e) => e.data.accountId === accountId && e.data.kind !== "income")
    .reduce((sum, e) => sum + Math.round(e.data.amount * minorFactor(p.currency)), 0);
  const enough = Boolean(
    account && account.currency === p.currency && account.balanceMinor - reserved >= p.amountMinor,
  );
  async function pay() {
    if (!account || !enough || choice === "unpaid") return;
    setBusy(true);
    try {
      await enqueueEntry(userId, {
        data: {
          clientId: bill.id,
          accountId,
          kind: "expense",
          amount: fromMinor(p.amountMinor, p.currency),
          category: p.subtype === "emi" ? "Bills" : p.category,
          note: [p.name, p.note].filter(Boolean).join(" ").slice(0, 200),
          occurredOn: date,
          ...(p.subtype === "sip" ? { sipBillId: bill.id, units } : {}),
        },
        currency: p.currency,
        createdAt: Date.now(),
      });
      setOpen(false);
      toast.success("Payment saved locally; waiting for online acknowledgement.");
    } catch {
      toast.error("Payment could not save. This bill remains unpaid; retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t py-4">
      <div className="min-w-0">
        <h2 className="font-medium">
          {p.name} · {formatMoney(p.amountMinor, p.currency)}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Due {p.date} ·{" "}
          {p.paid
            ? "Payment recorded"
            : entry
              ? `Payment ${entry.status}`
              : p.paymentStatus !== "unpaid"
                ? p.paymentStatus
                : p.date < toISODate(new Date())
                  ? "Overdue · not paid"
                  : "Not paid"}
        </p>
        {linked && (
          <p className="mt-1 text-sm">
            {linked.name} · balance {formatMoney(linked.balanceMinor, p.currency)}
          </p>
        )}
        {!p.paid && linked && shortfall > 0 && (
          <p className="mt-1 text-sm text-warning">
            Low balance · shortfall {formatMoney(shortfall, p.currency)}
          </p>
        )}
        {p.penaltyMinor > 0 && (
          <p className="mt-1 text-sm text-warning">
            Separate penalty to review: {formatMoney(p.penaltyMinor, p.currency)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={p.paid || Boolean(entry)}
          onClick={() => {
            setChoice(DEFAULT_PAYMENT_CHOICE);
            setOpen(true);
          }}
        >
          Review payment
        </Button>
        {entry?.status === "completed" && !p.paid && (
          <Button
            disabled={!online || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await finish({ data: { id: bill.id } });
                await invalidateMoney(qc);
              } catch (e) {
                toast.error(
                  e instanceof Error ? e.message : "Retry closing the bill; payment is retained.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            Close & schedule next
          </Button>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{p.name} · payment review</DialogTitle>
            <DialogDescription>
              Due {p.date}. Record only a payment you have actually made.
            </DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-3">
            <legend className="mb-3 text-sm font-medium">Was this paid?</legend>
            {[
              ["unpaid", "Not paid / skipped"],
              ["paid", "Paid from linked account"],
              ["other", "Paid from another account"],
              ["transfer", "Transfer funds, then confirm payment"],
              ["missed", "Missed / bounced"],
            ].map(([value, label]) => (
              <label key={value} className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="radio"
                  name={`choice-${bill.id}`}
                  value={value}
                  checked={choice === value}
                  onChange={(e) => {
                    setChoice(e.target.value);
                    if (e.target.value === "other") setAccount("");
                    if (e.target.value === "paid" || e.target.value === "transfer")
                      setAccount(p.accountId ?? accountId);
                  }}
                />
                {label}
              </label>
            ))}
          </fieldset>
          {choice === "unpaid" && <Button onClick={() => setOpen(false)}>Keep unpaid</Button>}
          {(choice === "paid" || choice === "other" || choice === "transfer") && (
            <>
              <label className="grid gap-2 text-sm">
                Payment account
                <select
                  className="min-h-11 rounded-md border bg-background px-3"
                  value={accountId}
                  onChange={(e) => setAccount(e.target.value)}
                >
                  <option value="">Choose account</option>
                  {accounts
                    .filter(
                      (a) =>
                        a.currency === p.currency && (choice !== "other" || a.id !== p.accountId),
                    )
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {formatMoney(a.balanceMinor, p.currency)}
                      </option>
                    ))}
                </select>
              </label>
              <label className="grid gap-2 text-sm">
                Actual payment date
                <Input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              {p.subtype === "sip" && (
                <label className="grid gap-2 text-sm">
                  Actual units received
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={units}
                    onChange={(e) => setUnits(Number(e.target.value))}
                  />
                </label>
              )}
              {!enough && (
                <p className="text-sm text-warning">
                  This account does not cover the payment after local pending entries. Choose the
                  actual paying account or transfer funds first. For cash or other means, add that
                  account and record its funding.
                </p>
              )}
            </>
          )}
          {choice === "transfer" && account && !enough && (
            <>
              <label className="grid gap-2 text-sm">
                Transfer from
                <select
                  className="min-h-11 rounded-md border bg-background px-3"
                  value={fundingId}
                  onChange={(e) => setFunding(e.target.value)}
                >
                  <option value="">Choose funding account</option>
                  {accounts
                    .filter(
                      (a) =>
                        a.id !== accountId &&
                        a.currency === p.currency &&
                        a.balanceMinor >=
                          paymentShortfall(account.balanceMinor - reserved, p.amountMinor),
                    )
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {formatMoney(a.balanceMinor, p.currency)}
                      </option>
                    ))}
                </select>
              </label>
              <Button
                variant="outline"
                disabled={!fundingId || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const id = await pairedId(`bill-topup:${bill.id}`);
                    if (records.some((r) => r.data.clientId === id)) {
                      toast.info(
                        "Top-up already saved. Wait for acknowledgement or review sync history.",
                      );
                      return;
                    }
                    await enqueueEntry(userId, {
                      data: {
                        clientId: id,
                        accountId: fundingId,
                        destinationId: accountId,
                        kind: "transfer",
                        amount: fromMinor(
                          paymentShortfall(account.balanceMinor - reserved, p.amountMinor),
                          p.currency,
                        ),
                        category: "Internal transfer",
                        note: `Top-up for ${p.name}`,
                        occurredOn: date,
                      },
                      currency: p.currency,
                      createdAt: Date.now(),
                    });
                    toast.success(
                      "Top-up saved. Confirm payment after the updated balance is acknowledged.",
                    );
                  } catch {
                    toast.error("Transfer could not save. The bill remains unpaid.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Save top-up transfer
              </Button>
            </>
          )}
          {choice === "missed" && (
            <>
              <label className="grid gap-2 text-sm">
                Penalty incurred · tracked, not charged
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={penalty}
                  onChange={(e) => setPenalty(Number(e.target.value))}
                />
              </label>
              <Button
                disabled={!online || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await save({
                      data: {
                        ...bill,
                        payload: {
                          ...p,
                          paid: false,
                          paymentStatus: "bounced",
                          penaltyMinor: Math.round(penalty * minorFactor(p.currency)),
                        },
                      },
                    });
                    await invalidateMoney(qc);
                    setOpen(false);
                  } catch {
                    toast.error("Could not save the status; balances are unchanged.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Mark missed / bounced
              </Button>
            </>
          )}
          {(choice === "paid" || choice === "other" || choice === "transfer") && (
            <Button disabled={!enough || busy || !date} onClick={() => void pay()}>
              {busy ? "Saving…" : "Confirm actual payment"}
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
