import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/core/auth/middleware";
import { backupSchema } from "./schema";
export const exportFinancialData = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { getDb } = await import("@/core/db/client");
    const { accountsRepo } = await import("../accounts/repository");
    const { transactionsRepo } = await import("../transactions/repository");
    const { budgetsRepo } = await import("../budgets/repository");
    const { settingsRepo } = await import("../settings/repository");
    const { planningRepo } = await import("../planning/repository");
    const db = await getDb();
    const [accounts, txs, budgets, settings, records] = await Promise.all([
      accountsRepo.list(db, context.userId),
      transactionsRepo.list(db, context.userId, {}, 100001),
      budgetsRepo.list(db, context.userId),
      settingsRepo.get(db, context.userId),
      planningRepo.list(db, context.userId),
    ]);
    return backupSchema.parse({
      version: 1,
      id: crypto.randomUUID(),
      exportedAt: new Date().toISOString(),
      baseCurrency: settings.baseCurrency,
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        currency: a.currency,
        openingBalanceMinor: a.openingBalanceMinor,
      })),
      transactions: txs.map((t) => ({
        id: t.id,
        accountId: t.accountId,
        kind: t.kind,
        transferId: t.transferId,
        currency: t.currency,
        amountMinor: t.amountMinor,
        category: t.category,
        note: t.note,
        occurredOn: t.occurredOn,
      })),
      budgets: budgets.map((b) => ({
        category: b.category,
        monthlyLimitMinor: b.monthlyLimitMinor,
      })),
      records,
    });
  });
export const restoreFinancialData = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ backup: backupSchema, confirm: z.literal(true) }))
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client"),
      { restoreBackup } = await import("./repository");
    return restoreBackup(await getDb(), context.userId, data.backup);
  });
