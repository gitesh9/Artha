/**
 * Rebuilds a statement table from the positioned text of a PDF. Cells are placed
 * by where they sit under the column headings, so empty columns stay empty.
 */
import { headingKind } from "./table";

export type PdfItem = { str: string; x: number; y: number; width: number };
type Column = {
  kind: "date" | "debit" | "credit" | "amount" | "balance" | "type" | "reference";
  center: number;
  left: number;
};

export const PDF_HEADINGS = ["Date", "Narration", "Debit", "Credit", "Amount", "Dr/Cr", "Balance"];
const CELL = { debit: 2, credit: 3, amount: 4, type: 5, balance: 6 } as const;

const DATE =
  /^(\d{1,2}[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/. ]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}[A-Za-z]{3}\d{2,4})(?=\s|$)/;
/** Statement amounts carry paise; reference numbers do not. */
const MONEY = /^-?(?:₹\s*)?\d[\d,]*\.\d{2}(?:\s*\(?(?:dr|cr)\)?\.?)?$/i;
const FOOTER =
  /opening balance|closing balance|total|statement|page \d|balance|generated|registered office/i;

/** Items on one visual line, left to right, lines top to bottom. */
function toLines(items: PdfItem[]) {
  const lines: { y: number; items: PdfItem[] }[] = [];
  for (const item of [...items].sort((a, b) => b.y - a.y)) {
    if (!item.str.trim()) continue;
    const line = lines.at(-1);
    if (line && Math.abs(line.y - item.y) <= 3) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x);
  return lines;
}

function headerColumns(items: PdfItem[]): Column[] | null {
  const columns: Column[] = [];
  let valueDate: Column | null = null;
  for (const item of items) {
    const kind = headingKind(item.str);
    if (!kind || kind === "note") continue;
    const column = { center: item.x + item.width / 2, left: item.x };
    if (kind === "valueDate") valueDate = { kind: "date", ...column };
    else columns.push({ kind, ...column });
  }
  if (!columns.some((c) => c.kind === "date") && valueDate) columns.push(valueDate);
  const has = (kind: Column["kind"]) => columns.some((c) => c.kind === kind);
  return has("date") && (has("debit") || has("credit") || has("amount")) ? columns : null;
}

/** Headings often wrap ("Withdrawal" over "Amt."), so join what sits above one another. */
function stacked(lines: { items: PdfItem[] }[]) {
  const cells: PdfItem[] = [];
  for (const item of lines.flatMap((line) => line.items)) {
    const cell = cells.find((c) => item.x < c.x + c.width && c.x < item.x + item.width);
    if (!cell) cells.push({ ...item });
    else {
      const right = Math.max(cell.x + cell.width, item.x + item.width);
      cell.x = Math.min(cell.x, item.x);
      cell.width = right - cell.x;
      cell.str = `${cell.str} ${item.str}`;
    }
  }
  return cells.sort((a, b) => a.x - b.x);
}

/** The heading block starting at this line: up to three closely spaced lines. */
function headerAt(lines: { y: number; items: PdfItem[] }[], start: number) {
  let best: { columns: Column[]; size: number } | null = null;
  for (let size = 1; size <= 3; size++) {
    const band = lines.slice(start, start + size);
    if (band.length < size) break;
    if (size > 1) {
      const tight = band.every((line, i) => i === 0 || band[i - 1]!.y - line.y <= 13);
      // Heading text has no figures; a line with digits is data.
      if (!tight || band.some((line) => line.items.some((item) => /\d/.test(item.str)))) break;
    }
    const columns = headerColumns(stacked(band));
    if (columns && columns.length > (best?.columns.length ?? 0)) best = { columns, size };
  }
  return best;
}

const isTransaction = (cells: string[]) => Boolean(cells[0]) || cells.slice(2).some(Boolean);

/**
 * A long narration wraps below its row, or both above and below when the row is
 * vertically centred. Text on its own joins the transaction line next to it.
 */
function joinWrapped(lines: { y: number; cells: string[] | null }[]) {
  const rows: string[][] = [];
  let open: { y: number; cells: string[] } | null = null;
  let above: string[] = [];
  lines.forEach(({ y, cells }, index) => {
    if (!cells) {
      // A heading row: nothing carries across it.
      open = null;
      above = [];
    } else if (isTransaction(cells)) {
      cells[1] = [...above, cells[1]].filter(Boolean).join(" ");
      above = [];
      rows.push(cells);
      open = { y, cells };
    } else if (FOOTER.test(cells[1] ?? "")) {
      // Kept so that totals and opening balances are recognised later.
      rows.push(cells);
      open = null;
    } else if (cells[1]) {
      const next = lines[index + 1];
      const toNext = next?.cells && isTransaction(next.cells) ? y - next.y : Infinity;
      const toPrevious = open ? open.y - y : Infinity;
      if (toNext <= 10 && toNext < toPrevious) above.push(cells[1]);
      else if (open && toPrevious <= 20) {
        open.cells[1] = `${open.cells[1]} ${cells[1]}`.trim();
        open.y = y;
      }
    }
  });
  return rows;
}

/** Null when no heading row is found, so the caller can fall back to plain text. */
export function pdfGrid(pages: PdfItem[][]): string[][] | null {
  const grid: string[][] = [];
  let columns: Column[] | null = null;
  const found = new Set<number>();

  for (const page of pages) {
    // Each line of the page as cells, with its height, before wrapped text is joined.
    const placed: { y: number; cells: string[] | null }[] = [];
    const lines = toLines(page);
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]!;
      const header = headerAt(lines, index);
      if (header) {
        columns = header.columns;
        for (const c of columns) if (c.kind in CELL) found.add(CELL[c.kind as keyof typeof CELL]);
        index += header.size - 1;
        placed.push({ y: line.y, cells: null });
        continue;
      }
      if (!columns) continue;
      const money = columns.filter((c) =>
        ["debit", "credit", "amount", "balance"].includes(c.kind),
      );
      const moneyLeft = Math.min(...money.map((c) => c.left));
      const cells = PDF_HEADINGS.map(() => "");
      const note: string[] = [];
      let lastAmount = -1;

      for (const item of line.items) {
        let text = item.str.trim();
        const center = item.x + item.width / 2;
        const nearest = (list: Column[]) =>
          list.reduce((a, b) =>
            Math.abs(b.center - center) < Math.abs(a.center - center) ? b : a,
          );
        if (MONEY.test(text) && item.x + item.width > moneyLeft - 40) {
          const column = nearest(money);
          lastAmount = CELL[column.kind as keyof typeof CELL];
          cells[lastAmount] = text;
          continue;
        }
        if (/^\(?(dr|cr)\)?\.?$/i.test(text)) {
          // "Dr"/"Cr" printed beside an amount, or in its own column.
          if (columns.some((c) => c.kind === "type")) cells[CELL.type] = text.replace(/\W/g, "");
          else if (lastAmount >= 0) cells[lastAmount] += ` ${text.replace(/\W/g, "")}`;
          continue;
        }
        const date = text.match(DATE)?.[1];
        if (date && nearest(columns).kind === "date") {
          if (!cells[0]) cells[0] = date;
          text = text.slice(date.length).trim();
          if (!text) continue;
        }
        if (item.x >= moneyLeft) continue;
        if (/^\d{6,}$/.test(text) && columns.some((c) => c.kind === "reference")) continue;
        note.push(text);
      }
      cells[1] = note.join(" ");

      placed.push({ y: line.y, cells });
    }
    grid.push(...joinWrapped(placed));
  }
  if (!columns) return null;
  // Keep only the columns this statement has, so an unused one doesn't decide the direction.
  const kept = PDF_HEADINGS.map((_, i) => i).filter((i) => i < 2 || found.has(i));
  return [PDF_HEADINGS, ...grid].map((row) => kept.map((i) => row[i] ?? ""));
}
