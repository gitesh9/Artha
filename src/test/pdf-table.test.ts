import { describe, expect, it } from "vitest";
import { pdfGrid, type PdfItem } from "@/features/imports/pdf-table";
import { buildRows, findTable } from "@/features/imports/table";

const at = (str: string, x: number, y: number, width = str.length * 5): PdfItem => ({
  str,
  x,
  y,
  width,
});
/** Right-aligned, as amounts are printed. */
const money = (str: string, right: number, y: number) => at(str, right - str.length * 5, y);
const header = (y: number) => [
  at("Date", 40, y),
  at("Narration", 180, y),
  at("Chq./Ref.No.", 300, y),
  at("Withdrawal Amt.", 370, y),
  at("Deposit Amt.", 460, y),
  at("Closing Balance", 540, y),
];
const read = (pages: PdfItem[][]) => {
  const grid = pdfGrid(pages)!;
  const table = findTable(grid)!;
  return buildRows(grid, table.header, table.map, () => "id").rows.map((r) => [
    r.date,
    r.kind,
    r.amount,
    r.note,
  ]);
};

describe("PDF statement tables", () => {
  it("places amounts by column, joins wrapped narrations and continues over pages", () => {
    const rows = read([
      [
        at("Statement of account for 01/12/2026 to 31/12/2026", 40, 760),
        ...header(700),
        at("01/12/26", 40, 680),
        at("UPI-GROCERY", 100, 680),
        at("000123456789", 300, 680),
        money("500.00", 440, 680),
        money("9,500.00", 620, 680),
        at("STORE MUMBAI", 100, 668),
        at("Page 1 of 2", 280, 40),
      ],
      [at("13/12/26 SALARY", 40, 700), money("50,000.00", 515, 700), money("59,500.00", 620, 700)],
    ]);
    expect(rows).toEqual([
      ["2026-12-01", "expense", 500, "UPI-GROCERY STORE MUMBAI"],
      ["2026-12-13", "income", 50000, "SALARY"],
    ]);
  });
  it("attaches a detached Dr marker to its amount", () => {
    expect(
      read([
        [
          at("Txn Date", 40, 700),
          at("Description", 120, 700),
          at("Amount", 420, 700),
          at("05-Dec-2026", 40, 680),
          at("ATM WDL", 120, 680),
          money("2,000.00", 450, 680),
          at("Dr", 455, 680),
        ],
      ]),
    ).toEqual([["2026-12-05", "expense", 2000, "ATM WDL"]]);
  });
  it("reads headings that wrap onto two lines", () => {
    expect(
      read([
        [
          at("Withdrawal", 320, 744),
          at("Deposit", 420, 744),
          at("Closing", 514, 744),
          at("Date", 38, 737),
          at("Narration", 94, 737),
          at("Amt.", 345, 731),
          at("Amt.", 430, 731),
          at("Balance", 512, 731),
          at("01/12/26", 38, 714),
          at("UPI-GROCERY", 94, 714),
          money("500.00", 386, 714),
          money("9,500.00", 558, 714),
        ],
      ]),
    ).toEqual([["2026-12-01", "expense", 500, "UPI-GROCERY"]]);
  });
  it("joins narration wrapped above and below a centred row", () => {
    expect(
      read([
        [
          ...header(700),
          at("09/12/26", 40, 648),
          at("UPI-TEA", 100, 648),
          money("20.00", 440, 648),
          at("SALARY", 100, 632),
          at("13/12/26", 40, 625),
          money("50,000.00", 515, 625),
          at("DECEMBER", 100, 618),
        ],
      ]).map((r) => r[3]),
    ).toEqual(["UPI-TEA", "SALARY DECEMBER"]);
  });
  it("returns null without a heading row", () =>
    expect(pdfGrid([[at("Grand total 500.00", 40, 700)]])).toBeNull());
});
