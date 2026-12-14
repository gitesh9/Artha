import { z } from "zod";
import { CURRENCIES } from "@/shared/money";
import { recordInput } from "../planning/schema";
import { validDate } from "../insights/service";
const id = z.string().uuid(),
  minor = z.number().int().safe().nonnegative();
export const backupSchema = z
  .object({
    version: z.literal(1),
    id,
    exportedAt: z.string().datetime(),
    baseCurrency: z.enum(CURRENCIES),
    accounts: z
      .array(
        z
          .object({
            id,
            name: z.string().min(1).max(60),
            type: z.enum(["bank", "cash", "card", "wallet"]),
            currency: z.enum(CURRENCIES),
            openingBalanceMinor: z.number().int().safe(),
          })
          .strict(),
      )
      .max(200),
    transactions: z
      .array(
        z
          .object({
            id,
            accountId: id,
            kind: z.enum(["income", "expense", "transfer_in", "transfer_out"]),
            transferId: id.nullable().default(null),
            amountMinor: minor.positive(),
            currency: z.enum(CURRENCIES),
            category: z.string().min(1).max(40),
            note: z.string().max(200).nullable(),
            occurredOn: z.string().refine(validDate),
          })
          .strict(),
      )
      .max(100000),
    budgets: z
      .array(
        z
          .object({ category: z.string().min(1).max(40), monthlyLimitMinor: minor.positive() })
          .strict(),
      )
      .max(100),
    records: z.array(recordInput).max(10000),
  })
  .strict()
  .superRefine((v, c) => {
    const accounts = new Map(v.accounts.map((a) => [a.id, a])),
      records = new Map(v.records.map((r) => [r.id, r]));
    for (const t of v.transactions)
      if (!accounts.has(t.accountId) || accounts.get(t.accountId)?.currency !== t.currency)
        c.addIssue({
          code: "custom",
          message: "An entry has an unknown account or mismatched currency.",
        });
    if (
      accounts.size !== v.accounts.length ||
      new Set(v.transactions.map((t) => t.id)).size !== v.transactions.length ||
      records.size !== v.records.length ||
      new Set(v.budgets.map((b) => b.category)).size !== v.budgets.length
    )
      c.addIssue({ code: "custom", message: "Duplicate IDs or budget categories in backup" });
    const pairs = new Map<string, typeof v.transactions>();
    for (const t of v.transactions) {
      if (t.kind.startsWith("transfer_")) {
        if (!t.transferId) c.addIssue({ code: "custom", message: "Transfer pair missing" });
        else pairs.set(t.transferId, [...(pairs.get(t.transferId) ?? []), t]);
      } else if (t.transferId)
        c.addIssue({ code: "custom", message: "Income or expense cannot reference a transfer" });
    }
    for (const pair of pairs.values())
      if (
        pair.length !== 2 ||
        !pair.some((t) => t.kind === "transfer_in") ||
        !pair.some((t) => t.kind === "transfer_out") ||
        pair[0]?.accountId === pair[1]?.accountId ||
        pair[0]?.occurredOn !== pair[1]?.occurredOn ||
        (pair[0]?.currency === pair[1]?.currency && pair[0]?.amountMinor !== pair[1]?.amountMinor)
      )
        c.addIssue({ code: "custom", message: "Invalid internal transfer pair" });
    for (const r of v.records) {
      const p = r.payload;
      if (
        p.accountId &&
        (!accounts.has(p.accountId) || accounts.get(p.accountId)?.currency !== p.currency)
      )
        c.addIssue({ code: "custom", message: "Planning record has an invalid account" });
      if (r.kind === "salary" && !p.accountId)
        c.addIssue({ code: "custom", message: "Salary schedule needs a credit account" });
      if (
        r.kind === "bill" &&
        p.subtype === "sip" &&
        (!p.accountId || !p.linkedId || records.get(p.linkedId)?.kind !== "holding")
      )
        c.addIssue({ code: "custom", message: "SIP needs an account and holding" });
      if (p.linkedId) {
        const parent = records.get(p.linkedId);
        if (
          !parent ||
          parent.payload.currency !== p.currency ||
          (r.kind === "flow" && parent.kind !== "holding") ||
          (r.kind === "contribution" && parent.kind !== "goal")
        )
          c.addIssue({ code: "custom", message: "Planning record has an invalid linked parent" });
      }
      if ((r.kind === "flow" || r.kind === "contribution") && !p.linkedId)
        c.addIssue({ code: "custom", message: "Planning record needs a linked parent" });
    }
  });
export type FinancialBackup = z.infer<typeof backupSchema>;
