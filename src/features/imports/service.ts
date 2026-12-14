import { validDate } from "../insights/service";
export type ImportRow = {
  id: string;
  date: string;
  amount: number;
  kind: "income" | "expense";
  note: string;
  category: string;
  selected: boolean;
  error: string;
  duplicate: boolean;
};
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** `format` only settles all-number dates; named months and year-first dates are unambiguous. */
export function parseStatementDate(text: string, format: "DMY" | "MDY" | "YMD") {
  const value = text.trim().replace(/[ T,]+\d{1,2}:\d{2}.*$/, "");
  const named = value.match(/^(\d{1,2})[-/. ]?([a-z]{3,9})[-/. ,]*(\d{2}|\d{4})$/i);
  let y: number, m: number, d: number;
  if (named) {
    d = Number(named[1]);
    m = MONTHS.indexOf(named[2]!.slice(0, 3).toLowerCase()) + 1;
    y = Number(named[3]);
  } else {
    const parts = value.match(/^(\d{1,4})[-/. ](\d{1,2})[-/. ](\d{1,4})$/);
    if (!parts) return "";
    const [a, b, c] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    const order = parts[1]!.length === 4 ? "YMD" : format;
    [y, m, d] = order === "YMD" ? [a, b, c] : order === "DMY" ? [c, b, a] : [c, a, b];
  }
  if (y < 100) y += 2000;
  const result = `${y.toString().padStart(4, "0")}-${m.toString().padStart(2, "0")}-${d.toString().padStart(2, "0")}`;
  return y >= 1900 && validDate(result) ? result : "";
}
export function parseAmount(value: string) {
  const raw = value
    .trim()
    .replace(/^(?:₹|INR|Rs\.?|USD|EUR|GBP)\s*/i, "")
    .replace(/,/g, "")
    .replace(/\s*\(?(?:DR|CR)\)?\.?$/i, "");
  if (!/^-?\d+(?:\.\d{1,3})?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
export function fingerprint(row: { date: string; amount: number; kind: string; note: string }) {
  return [
    row.date,
    row.amount.toFixed(2),
    row.kind,
    row.note.trim().toLowerCase().replace(/\s+/g, " "),
  ].join("|");
}
export function normalizeRow(
  raw: string[],
  map: {
    date: number;
    debit: number;
    credit: number;
    amount: number;
    type?: number;
    note: number;
    format: "DMY" | "MDY" | "YMD";
  },
  id: string,
): ImportRow {
  const cell = (index: number | undefined) =>
    index === undefined || index < 0 ? "" : (raw[index] ?? "").trim();
  const date = parseStatementDate(cell(map.date), map.format);
  const debit = parseAmount(cell(map.debit)) ?? 0;
  const credit = parseAmount(cell(map.credit)) ?? 0;
  const amount = parseAmount(cell(map.amount)) ?? 0;
  const value = Math.abs(debit || credit || amount);
  const error = !date
    ? "Review the date"
    : debit && credit
      ? "Both debit and credit are present"
      : value <= 0
        ? "Review the amount"
        : "";
  return {
    id,
    date,
    amount: value,
    kind: direction(map, debit, credit, amount, cell(map.amount), cell(map.type)),
    note: cell(map.note).slice(0, 200),
    category: "Other",
    selected: !error,
    error,
    duplicate: false,
  };
}
function direction(
  map: { debit: number; credit: number },
  debit: number,
  credit: number,
  amount: number,
  amountText: string,
  type: string,
): "income" | "expense" {
  if (credit) return "income";
  if (debit) return "expense";
  const marker =
    /(dr|cr)\)?\.?$/i.exec(amountText)?.[1] ?? /^(dr|cr|debit|credit)/i.exec(type)?.[1];
  if (marker) return /^c/i.test(marker) ? "income" : "expense";
  // A signed amount column: positive is money in.
  return amount > 0 && map.debit < 0 && map.credit < 0 ? "income" : "expense";
}
/**
 * What is already in an account. Entries synced from this device normally appear
 * in the server list too, so those are not counted twice.
 */
export function recordedKeys(server: string[], synced: string[], waiting: string[]): string[] {
  const unseen = new Map<string, number>();
  for (const key of server) unseen.set(key, (unseen.get(key) ?? 0) + 1);
  const missing = synced.filter((key) => {
    const count = unseen.get(key) ?? 0;
    if (count) unseen.set(key, count - 1);
    return !count;
  });
  return [...server, ...missing, ...waiting];
}
/**
 * Marks rows that are already recorded. Each recorded entry accounts for one
 * matching row, so two genuine identical payments in a statement are both kept.
 */
export function markDuplicates(rows: ImportRow[], recorded: string[]): ImportRow[] {
  const remaining = new Map<string, number>();
  for (const key of recorded) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  return rows.map((row) => {
    const key = fingerprint(row);
    const count = remaining.get(key) ?? 0;
    if (!count) return { ...row, duplicate: false };
    remaining.set(key, count - 1);
    return { ...row, duplicate: true, selected: false };
  });
}
/** Select only an explicitly labelled total, never a subtotal/tax or arbitrary number. */
export function receiptTotal(text: string) {
  const values = text
    .split(/\r?\n/)
    .map(
      (line) =>
        line.match(
          /^\s*(?:grand\s+total|total\s+(?:amount|paid|due)|amount\s+(?:paid|due)|total)\s*[:=-]?\s*(?:₹|INR|Rs\.?|USD|EUR|GBP)?\s*([\d,]+(?:\.\d{1,2})?)\s*$/i,
        )?.[1],
    )
    .filter((v): v is string => Boolean(v))
    .map(parseAmount)
    .filter((v): v is number => v !== null && v > 0);
  const unique = [...new Set(values)];
  return unique.length === 1 ? (unique[0] ?? null) : null;
}
