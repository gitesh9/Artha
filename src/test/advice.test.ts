import { describe, expect, it } from "vitest";
import { adviceAllowed } from "@/features/advice/access";
import { addsFigures } from "@/features/advice/explain";
import { describeHistory } from "@/features/advice/market";
import { adviceFor, type AdviceFacts } from "@/features/advice/rules";

const facts: AdviceFacts = {
  today: "2026-12-14",
  missingHistory: false,
  surplus: 1_000_000,
  buffer: 150_000,
  monthlyExpense: 100_000,
  obligations: 0,
  goals: [],
  debts: 0,
  overdue: 0,
};
const money = (n: number) => `Rs ${n}`;
const amounts = (input: Partial<AdviceFacts>) =>
  adviceFor({ ...facts, ...input }, "balanced", money).steps.map((s) => [s.key, s.amount]);

describe("who gets suggestions", () => {
  const user = { id: "user-1", email: "me@example.com", emailVerified: false };
  it("is closed when no list is set", () => expect(adviceAllowed(undefined, user)).toBe(false));
  it("accepts a listed access ID", () => expect(adviceAllowed("other, user-1", user)).toBe(true));
  it("accepts a listed email only once the provider has verified it", () => {
    expect(adviceAllowed("me@example.com", user)).toBe(false);
    expect(adviceAllowed("ME@example.com", { ...user, emailVerified: true })).toBe(true);
  });
});

describe("suggestion rules", () => {
  it("fills the emergency fund before anything else, then splits by appetite", () => {
    expect(amounts({})).toEqual([
      ["emergency", 450_000],
      ["shares", 275_000],
      ["stable", 220_000],
      ["gold", 55_000],
    ]);
  });
  it("never allocates more or less than what is spare", () => {
    for (const surplus of [1, 99, 450_001, 7_777_777]) {
      const total = amounts({ surplus }).reduce((sum, [, amount]) => sum + Number(amount), 0);
      expect(total).toBe(surplus);
    }
  });
  it("sets aside money for goals within three years, soonest first, and not for distant ones", () => {
    const steps = adviceFor(
      {
        ...facts,
        goals: [
          { name: "House", remaining: 900_000, date: "2035-01-01" },
          { name: "Car", remaining: 400_000, date: "2028-12-01" },
          { name: "Trip", remaining: 100_000, date: "2027-05-01" },
        ],
      },
      "cautious",
      money,
    ).steps;
    expect(steps.filter((s) => s.key === "goal").map((s) => [s.title, s.amount])).toEqual([
      ["Trip", 100_000],
      ["Car", 400_000],
    ]);
  });
  it("suggests nothing without history or spare money, and says why", () => {
    expect(adviceFor({ ...facts, missingHistory: true }, "growth", money).blocked).toContain(
      "month of expenses",
    );
    expect(adviceFor({ ...facts, surplus: 0 }, "growth", money).steps).toEqual([]);
  });
  it("puts overdue bills and debt up front", () =>
    expect(adviceFor({ ...facts, overdue: 1, debts: 5 }, "growth", money).warnings).toHaveLength(
      2,
    ));
});

describe("market figures", () => {
  const prices = [
    { date: "2023-12-05", value: 100 },
    { date: "2025-06-02", value: 160 },
    { date: "2025-09-01", value: 120 },
    { date: "2025-12-11", value: 130 },
    { date: "2026-12-11", value: 143 },
  ];
  it("measures returns and the worst fall", () =>
    expect(describeHistory(prices)).toEqual({
      date: "2026-12-11",
      oneYear: 10,
      threeYearPerYear: 12.7,
      worstFall: 25,
      belowHigh: 10.6,
    }));
  it("leaves out a period the history does not cover", () =>
    expect(describeHistory(prices.slice(-2))?.threeYearPerYear).toBeNull());
  it("says nothing from a single price", () =>
    expect(describeHistory(prices.slice(-1))).toBeNull());
});

describe("AI explanation guard", () => {
  const source = '{"spare":"₹1,00,000","shares":"50%"}';
  it("allows rewording the same figures", () =>
    expect(addsFigures("1. You have ₹1,00,000 spare; 50% is for shares.", source)).toBe(false));
  it("rejects invented figures", () =>
    expect(addsFigures("Expect 14% a year.", source)).toBe(true));
});
