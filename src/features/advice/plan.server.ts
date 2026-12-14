import { loadCashflow } from "@/features/planning/cashflow.server";
import { getYardsticks } from "@/core/integrations/market.server";
import { formatMoney } from "@/shared/money";
import { adviceFor, type Appetite } from "./rules";

export async function buildPlan(userId: string, appetite: Appetite) {
  const [cash, yardsticks] = await Promise.all([loadCashflow(userId), getYardsticks()]);
  const { records, convert, baseCurrency } = cash;
  const unpaid = records.filter((r) => r.kind === "bill" && !r.payload.paid);
  const goals = records
    .filter((r) => r.kind === "goal")
    .map((g) => {
      const saved = records
        .filter(
          (r) =>
            r.kind === "contribution" &&
            r.payload.linkedId === g.id &&
            r.payload.currency === g.payload.currency,
        )
        .reduce((sum, r) => sum + r.payload.amountMinor, g.payload.amountMinor);
      return {
        name: g.payload.name,
        remaining: convert(Math.max(0, g.payload.targetMinor - saved), g.payload.currency),
        date: g.payload.date,
      };
    });
  const money = (n: number) => formatMoney(n, baseCurrency);
  const result = adviceFor(
    {
      today: cash.asOf,
      missingHistory: cash.missingHistory,
      surplus: cash.surplus,
      buffer: cash.buffer,
      monthlyExpense: cash.monthlyExpense,
      obligations: cash.obligations,
      goals,
      debts: records
        .filter((r) => r.kind === "liability")
        .reduce((sum, r) => sum + convert(r.payload.valueMinor, r.payload.currency), 0),
      overdue: unpaid.filter((r) => r.payload.date < cash.asOf).length,
    },
    appetite,
    money,
  );
  return {
    ...result,
    surplus: cash.surplus,
    baseCurrency,
    asOf: cash.asOf,
    ratesStale: cash.rates.stale,
    yardsticks,
  };
}
