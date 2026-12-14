/**
 * Market data adapter. api.mfapi.in republishes AMFI's daily mutual fund prices
 * (free, no key). Each fund is a yardstick for a kind of investment, not a pick.
 * Nothing about the user is sent. Swap the provider here.
 */
import { describeHistory, type Yardstick } from "@/features/advice/market";

const FUNDS = [
  { key: "large", label: "Large Indian companies", code: 120716 },
  { key: "next", label: "Next 50 companies", code: 143341 },
  { key: "liquid", label: "Liquid (parking money)", code: 119091 },
  { key: "gold", label: "Gold", code: 119788 },
];
const TTL = 6 * 60 * 60 * 1000;
let cache: { at: number; value: Yardstick[] } | null = null;

async function load(fund: (typeof FUNDS)[number]): Promise<Yardstick | null> {
  const response = await fetch(`https://api.mfapi.in/mf/${fund.code}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as {
    meta?: { scheme_name?: string };
    data?: { date: string; nav: string }[];
  };
  const history = describeHistory(
    (body.data ?? []).map((row) => ({
      // The provider writes dates as dd-mm-yyyy.
      date: row.date.split("-").reverse().join("-"),
      value: Number(row.nav),
    })),
  );
  if (!history || !body.meta?.scheme_name) return null;
  return { key: fund.key, label: fund.label, fund: body.meta.scheme_name, ...history };
}

/** Whatever could be read; an empty list means the service is unreachable. */
export async function getYardsticks(): Promise<Yardstick[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.value;
  const value = (await Promise.all(FUNDS.map((f) => load(f).catch(() => null)))).filter(
    (y): y is Yardstick => y !== null,
  );
  if (value.length === FUNDS.length) cache = { at: Date.now(), value };
  return value.length ? value : (cache?.value ?? []);
}
