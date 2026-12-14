/** Finds the transaction table inside a bank statement and turns its rows into review entries. */
import { normalizeRow, parseAmount, parseStatementDate, type ImportRow } from "./service";

export type DateFormat = "DMY" | "MDY" | "YMD";
export type ColumnMap = {
  date: number;
  note: number;
  debit: number;
  credit: number;
  amount: number;
  type: number;
  balance: number;
  format: DateFormat;
};

/** Most rows reviewed in one go; the page says so when a file has more. */
export const MAX_ROWS = 1000;

export type ColumnKind = "date" | "note" | "debit" | "credit" | "amount" | "type" | "balance";

/** What a column heading means, across the wording Indian banks use. */
export function headingKind(text: string): ColumnKind | "valueDate" | "reference" | null {
  const h = text
    .toLowerCase()
    .replace(/\((?:inr|rs\.?|₹)[^)]*\)|\binr\b|₹/g, " ")
    .replace(/[^a-z/| ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!h) return null;
  if (/^value (date|dt)$/.test(h)) return "valueDate";
  if (/^((txn|tran|transaction|posting|post) )?(date|dt)$/.test(h)) return "date";
  if (/narration|particulars|description|remarks|details/.test(h)) return "note";
  if (/^(dr ?[/|] ?cr|cr ?[/|] ?dr|debit ?[/|] ?credit|type|txn type|transaction type)$/.test(h))
    return "type";
  if (/balance/.test(h)) return "balance";
  if (/chq|cheque|ref|utr/.test(h)) return "reference";
  if (/withdrawal|^debits?\b|^dr( amount| amt)?$|paid out/.test(h)) return "debit";
  if (/deposit|^credits?\b|^cr( amount| amt)?$|paid in/.test(h)) return "credit";
  if (/^((transaction|txn) )?(amount|amt)$/.test(h)) return "amount";
  return null;
}

export function findTable(grid: string[][]): { header: number; map: ColumnMap } | null {
  for (let header = 0; header < Math.min(grid.length, 60); header++) {
    const kinds = (grid[header] ?? []).map(headingKind);
    const column = (kind: string) => kinds.indexOf(kind as ColumnKind);
    const date = column("date") >= 0 ? column("date") : column("valueDate");
    const debit = column("debit");
    const credit = column("credit");
    const amount = debit < 0 && credit < 0 ? column("amount") : -1;
    if (date < 0 || (debit < 0 && credit < 0 && amount < 0)) continue;
    const map: ColumnMap = {
      date,
      note: column("note"),
      debit,
      credit,
      amount,
      type: column("type"),
      balance: column("balance"),
      format: "DMY",
    };
    map.format = detectDateFormat(grid.slice(header + 1).map((row) => row[date] ?? ""));
    return { header, map };
  }
  return null;
}

/** Day-first unless the values can only be month-first. Year-first is unambiguous. */
export function detectDateFormat(values: string[]): DateFormat {
  let monthFirst = false;
  for (const value of values) {
    const parts = value.trim().match(/^(\d{1,4})[-/. ](\d{1,2})[-/. ]/);
    if (!parts) continue;
    if (parts[1]!.length === 4) return "YMD";
    if (Number(parts[1]) > 12) return "DMY";
    if (Number(parts[2]) > 12) monthFirst = true;
  }
  return monthFirst ? "MDY" : "DMY";
}

const SUMMARY =
  /opening balance|closing balance|brought forward|carried forward|^b\/f\b|\btotal\b|statement summary|computer generated|page \d|end of statement/i;

const balanceOf = (text: string) => {
  const value = parseAmount(text);
  return value === null ? null : /dr\.?$/i.test(text.trim()) ? -value : value;
};

export function buildRows(
  grid: string[][],
  header: number,
  map: ColumnMap,
  newId: () => string,
): { rows: ImportRow[]; truncated: number } {
  const rows: ImportRow[] = [];
  const balances: (number | null)[] = [];
  let opening: number | null = null;
  let truncated = 0;
  const headings = JSON.stringify(grid[header] ?? []);
  let last: ImportRow | null = null;

  for (const raw of grid.slice(header + 1)) {
    if (raw.every((cell) => !cell.trim()) || JSON.stringify(raw) === headings) continue;
    const date = parseStatementDate(raw[map.date] ?? "", map.format);
    const hasMoney = [map.debit, map.credit, map.amount].some(
      (i) => i >= 0 && (parseAmount(raw[i] ?? "") ?? 0) !== 0,
    );
    const note = (map.note < 0 ? "" : (raw[map.note] ?? "")).trim();
    const summary = SUMMARY.test(raw.join(" ").trim()) || SUMMARY.test(note);
    if (!hasMoney) {
      if (summary) {
        if (/opening|brought forward|b\/f/i.test(raw.join(" ")) && map.balance >= 0)
          opening = balanceOf(raw[map.balance] ?? "");
        last = null;
      } else if (!date && note && last) {
        // Long narrations continue on the following line.
        last.note = `${last.note} ${note}`.slice(0, 200);
      }
      continue;
    }
    // A totals line has amounts but no date.
    if (!date && summary) {
      last = null;
      continue;
    }
    if (rows.length >= MAX_ROWS) {
      truncated++;
      continue;
    }
    last = normalizeRow(raw, map, newId());
    rows.push(last);
    balances.push(map.balance < 0 ? null : balanceOf(raw[map.balance] ?? ""));
  }
  if (map.amount >= 0) inferDirection(grid.slice(header + 1), map, rows, balances, opening);
  return { rows, truncated };
}

/**
 * One amount column with no sign and no Dr/Cr marker: the running balance says
 * whether money came in or went out. Without it, the row is left for review.
 */
function inferDirection(
  body: string[][],
  map: ColumnMap,
  rows: ImportRow[],
  balances: (number | null)[],
  opening: number | null,
) {
  const marked = body.some((raw) => /^\s*-|(dr|cr)\.?\s*$/i.test(raw[map.amount] ?? ""));
  if (
    marked ||
    (map.type >= 0 &&
      body.some((raw) => /^(dr|cr|debit|credit)/i.test(raw[map.type]?.trim() ?? "")))
  )
    return;
  if (map.balance < 0) return;
  const newestFirst = (rows[0]?.date ?? "") > (rows.at(-1)?.date ?? "");
  rows.forEach((row, i) => {
    const now = balances[i] ?? null;
    const before = newestFirst
      ? (balances[i + 1] ?? (i === rows.length - 1 ? opening : null))
      : i === 0
        ? opening
        : (balances[i - 1] ?? null);
    if (now !== null && before !== null && Math.abs(before + row.amount - now) < 0.01)
      row.kind = "income";
    else if (now !== null && before !== null && Math.abs(before - row.amount - now) < 0.01)
      row.kind = "expense";
    else {
      row.selected = false;
      row.error = "Check whether this is income or expense";
    }
  });
}
