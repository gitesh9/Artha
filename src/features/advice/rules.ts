/**
 * Fixed, explainable rules for spare money. No security is named and nothing is
 * predicted; every amount carries the reason for it.
 */
export const APPETITES = {
  cautious: { label: "Cautious", shares: 30 },
  balanced: { label: "Balanced", shares: 50 },
  growth: { label: "Growth", shares: 70 },
} as const;
export type Appetite = keyof typeof APPETITES;
const GOLD = 10;

export type AdviceFacts = {
  today: string;
  missingHistory: boolean;
  /** Spare money: balances minus scheduled payments and a 15-day spending buffer. */
  surplus: number;
  buffer: number;
  monthlyExpense: number;
  obligations: number;
  goals: { name: string; remaining: number; date: string }[];
  debts: number;
  overdue: number;
};
export type Step = {
  key: "emergency" | "goal" | "shares" | "stable" | "gold";
  title: string;
  where: string;
  amount: number;
  why: string[];
};

const monthsUntil = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / (86_400_000 * 30.44));

export function adviceFor(facts: AdviceFacts, appetite: Appetite, money: (n: number) => string) {
  const warnings: string[] = [];
  const steps: Step[] = [];
  if (facts.overdue > 0)
    warnings.push(
      `${facts.overdue} bill(s) are past their date and unpaid. Clear or update these first.`,
    );
  if (facts.debts > 0)
    warnings.push(
      `You record ${money(facts.debts)} of debt. Repaying credit cards and personal loans usually beats investing, because their interest is higher than returns you can expect.`,
    );
  if (facts.missingHistory)
    return {
      steps,
      warnings,
      blocked: "Record at least a month of expenses so your needs can be measured.",
    };
  if (facts.surplus <= 0)
    return {
      steps,
      warnings,
      blocked: `Nothing is spare yet: your balances are needed for ${money(facts.obligations)} of scheduled payments and a ${money(facts.buffer)} spending buffer.`,
    };

  let left = facts.surplus;
  const take = (wanted: number) => {
    const amount = Math.min(left, Math.max(0, wanted));
    left -= amount;
    return amount;
  };

  const target = facts.monthlyExpense * 6;
  const emergency = take(target - facts.buffer);
  if (emergency > 0)
    steps.push({
      key: "emergency",
      title: "Emergency fund",
      where: "Savings account, sweep-in deposit or liquid fund",
      amount: emergency,
      why: [
        `Six months of your recent spending is ${money(target)}; ${money(facts.buffer)} is already held back.`,
        "It must be reachable within a day or two and must not fall in value.",
      ],
    });

  const soon = facts.goals
    .filter((g) => g.remaining > 0 && monthsUntil(facts.today, g.date) <= 36)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const goal of soon) {
    const amount = take(goal.remaining);
    if (amount <= 0) break;
    const months = Math.max(0, monthsUntil(facts.today, goal.date));
    steps.push({
      key: "goal",
      title: goal.name,
      where:
        months <= 12 ? "Fixed deposit or liquid fund" : "Fixed deposit or short-term debt fund",
      amount,
      why: [
        `Needed ${months <= 0 ? "now" : `in about ${months} month(s)`}; ${money(goal.remaining)} still to save.`,
        "Money needed within three years should not be in shares, which can fall just before you need it.",
      ],
    });
  }

  if (left > 0) {
    const { shares, label } = APPETITES[appetite];
    const rest = left;
    const gold = take(Math.floor((rest * GOLD) / 100));
    const equity = take(Math.floor((rest * shares) / 100));
    const stable = take(left);
    const basis = `You chose ${label.toLowerCase()}: ${shares}% shares, ${GOLD}% gold, ${100 - shares - GOLD}% stable.`;
    if (equity > 0)
      steps.push({
        key: "shares",
        title: "Long-term growth",
        where: "Broad index funds, spread over several months",
        amount: equity,
        why: [basis, "Only for money you will not need for at least five years."],
      });
    if (stable > 0)
      steps.push({
        key: "stable",
        title: "Long-term stability",
        where: "PPF, fixed deposits or debt funds",
        amount: stable,
        why: [basis, "Steadies the total when shares fall."],
      });
    if (gold > 0)
      steps.push({
        key: "gold",
        title: "Gold",
        where: "Gold fund or sovereign gold bond",
        amount: gold,
        why: [basis, "Tends to behave differently from shares."],
      });
  }
  return { steps, warnings, blocked: null };
}
