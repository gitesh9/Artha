/** Keeps an AI rewrite honest: it may reword the plan, not add figures to it. */
export const explainRules =
  "You explain a personal money plan that fixed rules have already produced. Use plain, short English, at most 180 words. Use only the figures given. Do not add amounts, percentages, dates, returns, predictions, or the name of any fund, share, company or product. Do not tell the reader to buy anything specific.";

const figures = (text: string) =>
  (text.replace(/(\d),(?=\d)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

export function addsFigures(reply: string, facts: string): boolean {
  const known = new Set(figures(facts));
  // Small whole numbers are list markers and ordinary counting words.
  return figures(reply).some((n) => !known.has(n) && !(Number.isInteger(n) && n <= 12));
}
