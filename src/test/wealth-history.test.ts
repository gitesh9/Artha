import { expect, it } from "vitest";
import { wealthHistory, incomeBySource } from "@/features/planning/wealth-service";
import { recordInput } from "@/features/planning/schema";
const rates = { base: "INR", date: "2026-11-21", rates: { INR: 1 } };
const accounts = [
  { id: "bank", currency: "INR", openingBalanceMinor: 100000, createdAt: "2026-11-01T00:00:00Z" },
];
const entries = [
  {
    accountId: "bank",
    kind: "expense",
    amountMinor: 25000,
    currency: "INR",
    occurredOn: "2026-11-02",
    category: "Food",
  },
  {
    accountId: "bank",
    kind: "income",
    amountMinor: 50000,
    currency: "INR",
    occurredOn: "2026-11-03",
    category: "Salary",
  },
];
it("net worth includes dated opening balances, expenses and received income exactly once", () =>
  expect(wealthHistory(accounts, entries, [], rates, "INR", null, "2026-11-03")).toEqual([
    { date: "2026-11-01", accounts: 100000, assets: 0, liabilities: 0, net: 100000 },
    { date: "2026-11-02", accounts: 75000, assets: 0, liabilities: 0, net: 75000 },
    { date: "2026-11-03", accounts: 125000, assets: 0, liabilities: 0, net: 125000 },
  ]));
it("income source reports use received income in the chosen dates, not expected income", () =>
  expect(incomeBySource(entries, rates, "INR", "2026-11-03", "2026-11-03")).toEqual([
    { source: "Salary", amountMinor: 50000 },
  ]));
it("holding valuations carry forward and a linked account asset is not double counted", () => {
  const h = recordInput.parse({
    id: crypto.randomUUID(),
    kind: "holding",
    payload: {
      name: "FD",
      currency: "INR",
      date: "2026-11-01",
      amountMinor: 200000,
      valueMinor: 200000,
    },
  });
  const valuation = recordInput.parse({
    id: crypto.randomUUID(),
    kind: "flow",
    payload: {
      name: "Value",
      currency: "INR",
      date: "2026-11-03",
      amountMinor: 220000,
      linkedId: h.id,
      subtype: "valuation",
    },
  });
  const linked = recordInput.parse({
    id: crypto.randomUUID(),
    kind: "asset",
    payload: {
      name: "Bank duplicate",
      currency: "INR",
      date: "2026-11-01",
      amountMinor: 100000,
      valueMinor: 100000,
      accountId: "bank",
    },
  });
  const result = wealthHistory(
    accounts,
    entries,
    [h, valuation, linked],
    rates,
    "INR",
    null,
    "2026-11-03",
  );
  expect(result[0]?.net).toBe(300000);
  expect(result.at(-1)?.net).toBe(345000);
});
it("foreign balances with missing rates fail rather than becoming zero", () =>
  expect(() =>
    wealthHistory(
      [
        {
          ...accounts[0],
          id: "usd",
          currency: "USD",
          openingBalanceMinor: 100,
          createdAt: "2026-11-01",
        },
      ],
      [],
      [],
      rates,
      "INR",
      null,
      "2026-11-21",
    ),
  ).toThrow("withheld"));
