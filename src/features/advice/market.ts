/** Figures describing how a kind of investment has behaved, from its price history. */
export type Price = { date: string; value: number };
export type Yardstick = {
  key: string;
  label: string;
  fund: string;
  date: string;
  oneYear: number | null;
  threeYearPerYear: number | null;
  worstFall: number;
  belowHigh: number;
};

const DAY = 86_400_000;
const percent = (ratio: number) => Math.round(ratio * 1000) / 10;

/** `prices` may arrive in any order. Returns null when there is too little to say anything. */
export function describeHistory(prices: Price[]) {
  const sorted = prices
    .filter((p) => Number.isFinite(p.value) && p.value > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = sorted.at(-1);
  if (!last || sorted.length < 2) return null;
  const end = Date.parse(last.date);
  const before = (days: number) => {
    const target = new Date(end - days * DAY).toISOString().slice(0, 10);
    const found = sorted.filter((p) => p.date <= target).at(-1);
    // A price far older than asked for would misstate the period.
    return found && Date.parse(target) - Date.parse(found.date) <= 10 * DAY ? found : null;
  };
  const year = before(365);
  const three = before(1095);
  const since = new Date(end - 1095 * DAY).toISOString().slice(0, 10);
  let high = 0;
  let worst = 0;
  for (const p of sorted.filter((p) => p.date >= since)) {
    high = Math.max(high, p.value);
    worst = Math.max(worst, 1 - p.value / high);
  }
  return {
    date: last.date,
    oneYear: year ? percent(last.value / year.value - 1) : null,
    threeYearPerYear: three ? percent((last.value / three.value) ** (1 / 3) - 1) : null,
    worstFall: percent(worst),
    belowHigh: percent(1 - last.value / high),
  };
}
