import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/core/auth/middleware";
import { toMinor } from "@/shared/money";
import { transactionTags } from "./tags";
import { validDate } from "../insights/service";
import { PAGE_SIZE, tagSummary } from "./paging";

const filterSchema = z.object({
  from: z.string().nullish(),
  to: z.string().nullish(),
  kind: z.enum(["income", "expense", "transfer_in", "transfer_out"]).optional(),
  category: z.string().optional(),
  search: z.string().optional(),
  tag: z.string().optional(),
});

type Row = Awaited<ReturnType<(typeof import("./repository"))["transactionsRepo"]["list"]>>[number];
const view = (r: Row, names: Map<string, string>) => ({
  id: r.id,
  kind: r.kind,
  amountMinor: r.amountMinor,
  currency: r.currency,
  category: r.category,
  note: r.note,
  occurredOn: String(r.occurredOn),
  accountName: names.get(r.accountId) ?? "",
  accountId: r.accountId,
  tags: transactionTags(r.note),
  transferId: r.transferId,
});
async function load(userId: string) {
  const { getDb } = await import("@/core/db/client");
  const { transactionsRepo } = await import("./repository");
  const { accountsRepo } = await import("../accounts/repository");
  const db = await getDb();
  const names = async () =>
    new Map((await accountsRepo.list(db, userId)).map((a) => [a.id, a.name]));
  return { db, transactionsRepo, names };
}

/** Every entry in a bounded period, such as one calendar day. */
export const listTransactions = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .inputValidator(z.object({ from: z.string().min(10), to: z.string().min(10) }))
  .handler(async ({ data, context }) => {
    const { db, transactionsRepo, names } = await load(context.userId);
    const rows = await transactionsRepo.list(db, context.userId, data, 5001);
    if (rows.length > 5000) throw new Error("Narrow the dates to view a complete list.");
    const accounts = await names();
    return rows.map((r) => view(r, accounts));
  });

export const listTransactionPage = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .inputValidator(filterSchema.extend({ offset: z.number().int().min(0).default(0) }))
  .handler(async ({ data, context }) => {
    const { db, transactionsRepo, names } = await load(context.userId);
    const { offset, tag, ...filter } = data;
    const accounts = await names();
    const wanted = tag?.replace(/^#/, "").toLowerCase();
    let rows: Row[];
    let total: number;
    let summary: ReturnType<typeof tagSummary> | null = null;
    if (wanted) {
      // Tags live inside notes, so they are matched here before cutting the page.
      const matched = (await transactionsRepo.list(db, context.userId, filter, 100001)).filter(
        (r) => transactionTags(r.note).includes(wanted),
      );
      total = matched.length;
      rows = matched.slice(offset, offset + PAGE_SIZE);
      summary = tagSummary(matched.map((r) => ({ ...r, occurredOn: String(r.occurredOn) })));
    } else {
      [rows, total] = await Promise.all([
        transactionsRepo.page(db, context.userId, filter, offset, PAGE_SIZE),
        transactionsRepo.count(db, context.userId, filter),
      ]);
    }
    return { rows: rows.map((r) => view(r, accounts)), total, offset, summary };
  });

/** Entries in the dates being imported, to spot ones already recorded. */
export const importExistingTransactions = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .inputValidator(z.object({ from: z.string().min(10), to: z.string().min(10) }))
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client"),
      { transactionsRepo } = await import("./repository");
    const rows = await transactionsRepo.list(await getDb(), context.userId, data, 100001);
    if (rows.length > 100000)
      throw new Error(
        "Duplicate review exceeds its safe entry limit. No incomplete duplicate check is claimed.",
      );
    return rows.map((r) => ({
      accountId: r.accountId,
      kind: r.kind,
      amountMinor: r.amountMinor,
      currency: r.currency,
      note: r.note,
      occurredOn: String(r.occurredOn),
    }));
  });

/** One example of each monthly repeating expense, found on the server. */
export const getRecurringExpenses = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { db, transactionsRepo } = await load(context.userId);
    const { recurringCandidates } = await import("../planning/service");
    // Monthly repeats show up within two years.
    const from = new Date(Date.now() - 730 * 86_400_000).toISOString().slice(0, 10);
    const rows = await transactionsRepo.list(db, context.userId, { from, kind: "expense" }, 100001);
    return recurringCandidates(rows.map((r) => ({ ...r, occurredOn: String(r.occurredOn) }))).map(
      (r) => ({
        id: r.id,
        note: r.note,
        category: r.category,
        amountMinor: r.amountMinor,
        currency: r.currency,
        occurredOn: r.occurredOn,
        accountId: r.accountId,
      }),
    );
  });

export const createTransaction = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(
    z.object({
      accountId: z.string().min(1),
      clientId: z.string().uuid().optional(),
      kind: z.enum(["income", "expense", "transfer"]),
      destinationId: z.string().min(1).optional(),
      destinationAmount: z.number().positive().finite().optional(),
      sipBillId: z.string().uuid().optional(),
      units: z.number().nonnegative().finite().optional(),
      amount: z.number().positive().finite(),
      category: z.string().min(1).max(40),
      note: z.string().max(200).optional(),
      occurredOn: z.string().refine(validDate),
    }),
  )
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client");
    const { transactionsRepo } = await import("./repository");
    const { accountsRepo } = await import("../accounts/repository");
    const db = await getDb();
    if (data.kind === "transfer") {
      if (!data.clientId || !data.destinationId)
        throw new Error("Choose a destination account before transferring.");
      const { saveTransfer } = await import("./transfers.repository");
      return saveTransfer(db, context.userId, {
        ...data,
        clientId: data.clientId,
        destinationId: data.destinationId,
      });
    }
    if (data.sipBillId) {
      if (data.kind !== "expense" || data.clientId !== data.sipBillId)
        throw new Error("SIP needs a matching confirmed payment identifier.");
      const { saveSipPayment } = await import("../planning/sip.repository");
      return saveSipPayment(db, context.userId, {
        ...data,
        clientId: data.sipBillId,
        sipBillId: data.sipBillId,
      });
    }
    const acc = (await accountsRepo.list(db, context.userId)).find((a) => a.id === data.accountId);
    if (!acc) throw new Error("Account not found");
    const row = {
      id: data.clientId ?? crypto.randomUUID(),
      userId: context.userId,
      accountId: acc.id,
      kind: data.kind,
      amountMinor: toMinor(data.amount, acc.currency),
      currency: acc.currency,
      category: data.category,
      note: data.note || null,
      occurredOn: data.occurredOn,
    };
    await transactionsRepo.create(db, row);
    const saved = await transactionsRepo.byId(db, context.userId, row.id);
    const { sameTransaction } = await import("./service");
    if (!saved || !sameTransaction(saved, row))
      throw new Error("This entry could not be synced. Please review it before retrying.");
    return { ok: true };
  });

export const deleteTransaction = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client");
    const { transactionsRepo } = await import("./repository");
    const db = await getDb(),
      row = await transactionsRepo.byId(db, context.userId, data.id);
    if (row?.transferId) {
      const { transaction } = await import("@/core/db/schema"),
        { and, eq } = await import("drizzle-orm");
      await db
        .delete(transaction)
        .where(
          and(eq(transaction.userId, context.userId), eq(transaction.transferId, row.transferId)),
        );
    } else await transactionsRepo.remove(db, context.userId, data.id);
    return { ok: true };
  });
