import { describe, expect, it } from "vitest";
import { buildRows, findTable } from "@/features/imports/table";
import {
  fingerprint,
  markDuplicates,
  parseAmount,
  parseStatementDate,
  recordedKeys,
} from "@/features/imports/service";
import { parseQuickText } from "@/features/imports/sms";

let n = 0;
const read = (grid: string[][]) => {
  const table = findTable(grid);
  if (!table) throw new Error("No table found");
  return { ...table, ...buildRows(grid, table.header, table.map, () => String(n++)) };
};
const summary = (grid: string[][]) =>
  read(grid).rows.map((r) => [r.date, r.kind, r.amount, r.note, r.selected]);

describe("statement dates and amounts", () => {
  it.each([
    ["01/12/26", "2026-12-01"],
    ["01-Dec-2026", "2026-12-01"],
    ["1 Dec 2026", "2026-12-01"],
    ["01Dec26", "2026-12-01"],
    ["01/12/2026 14:32:10", "2026-12-01"],
    ["2026-12-01", "2026-12-01"],
  ])("reads %s", (text, expected) => expect(parseStatementDate(text, "DMY")).toBe(expected));
  it("reads Dr and Cr suffixes", () => {
    expect(parseAmount("1,23,456.50 Dr")).toBe(123456.5);
    expect(parseAmount("500.00(Cr)")).toBe(500);
    expect(parseAmount("-")).toBeNull();
  });
});

describe("finding the transaction table", () => {
  it("skips the bank's preamble and footer, joining wrapped narrations", () => {
    const grid = [
      ["HDFC BANK Ltd.", "", "", "", "", "", ""],
      ["Account No : XXXXXXXX1234", "", "", "", "", "", ""],
      [
        "Date",
        "Narration",
        "Chq./Ref.No.",
        "Value Dt",
        "Withdrawal Amt.",
        "Deposit Amt.",
        "Closing Balance",
      ],
      ["", "", "", "", "", "", ""],
      ["01/12/26", "UPI-GROCERY", "0001", "01/12/26", "500.00", "", "9,500.00"],
      ["", "STORE MUMBAI", "", "", "", "", ""],
      ["13/12/26", "SALARY", "0002", "13/12/26", "", "50,000.00", "59,500.00"],
      ["", "Statement Summary", "", "", "500.00", "50,000.00", ""],
    ];
    expect(read(grid).header).toBe(2);
    expect(summary(grid)).toEqual([
      ["2026-12-01", "expense", 500, "UPI-GROCERY STORE MUMBAI", true],
      ["2026-12-13", "income", 50000, "SALARY", true],
    ]);
  });
  it("uses a separate Dr/Cr column", () => {
    expect(
      summary([
        ["Txn Date", "Description", "Amount (INR)", "Dr/Cr"],
        ["05-Dec-2026", "ATM", "2,000.00", "DR"],
        ["06-Dec-2026", "Refund", "150.00", "CR"],
      ]).map((r) => r[1]),
    ).toEqual(["expense", "income"]);
  });
  it("treats a Dr suffix as money out", () => {
    expect(
      summary([
        ["Date", "Particulars", "Amount"],
        ["05/12/2026", "Rent", "500.00 Dr"],
        ["06/12/2026", "Interest", "12.00 Cr"],
      ]).map((r) => r[1]),
    ).toEqual(["expense", "income"]);
  });
  it.each([
    ["oldest first", false],
    ["newest first", true],
  ])("works out direction from the balance, %s", (_label, reverse) => {
    const body = [
      ["01/12/2026", "Fuel", "1000.00", "9000.00"],
      ["02/12/2026", "Salary", "5000.00", "14000.00"],
    ];
    const rows = summary([
      ["Date", "Narration", "Amount", "Balance"],
      ["", "Opening Balance", "", "10000.00"],
      ...(reverse ? body.reverse() : body),
    ]);
    expect(Object.fromEntries(rows.map((r) => [r[3], r[1]]))).toEqual({
      Fuel: "expense",
      Salary: "income",
    });
  });
  it("leaves a row for review when the direction cannot be told", () => {
    const [first] = read([
      ["Date", "Narration", "Amount", "Balance"],
      ["01/12/2026", "Unknown", "1000.00", "9000.00"],
    ]).rows;
    expect(first?.selected).toBe(false);
    expect(first?.error).toBe("Check whether this is income or expense");
  });
  it("keeps the signed-amount convention", () => {
    expect(
      summary([
        ["Date", "Description", "Amount"],
        ["2026-12-01", "Coffee", "-80.00"],
        ["2026-12-02", "Gift", "500.00"],
      ]).map((r) => r[1]),
    ).toEqual(["expense", "income"]);
  });
  it("detects month-first files", () => {
    expect(
      summary([
        ["Date", "Description", "Debit", "Credit"],
        ["12/25/2026", "Gift", "10.00", ""],
      ])[0]?.[0],
    ).toBe("2026-12-25");
  });
  it("finds no table in unrelated text", () =>
    expect(findTable([["Hello"], ["a", "b"]])).toBeNull());
});

describe("duplicates", () => {
  it("keeps two identical payments unless both are already recorded", () => {
    const { rows } = read([
      ["Date", "Narration", "Debit", "Credit"],
      ["01/12/2026", "Tea", "20.00", ""],
      ["01/12/2026", "Tea", "20.00", ""],
    ]);
    expect(markDuplicates(rows, []).map((r) => r.duplicate)).toEqual([false, false]);
    expect(markDuplicates(rows, [fingerprint(rows[0]!)]).map((r) => r.duplicate)).toEqual([
      true,
      false,
    ]);
  });
});

describe("recorded entries", () => {
  it("does not count a synced entry twice, and keeps ones the list has not caught up with", () => {
    expect(recordedKeys(["a", "b"], ["a", "c"], ["a"])).toEqual(["a", "b", "c", "a"]);
  });
});

describe("bank messages", () => {
  it.each([
    ["Rs.500.00 debited from A/c XX1234 and credited to shop@upi", "expense", 500],
    ["Dear UPI user A/C X1234 debited by 500.0 on date 01Dec26 trf to SHOP", "expense", 500],
    ["INR 2,000 credited to your A/c XX1234. Avl Bal INR 10,000", "income", 2000],
    ["Avl bal Rs 9,000. Rs 250 spent on your debit card at CAFE", "expense", 250],
    ["Refund of Rs 200 for your card purchase has been credited", "income", 200],
  ])("reads %s", (text, kind, amount) =>
    expect(parseQuickText(text)).toMatchObject({ kind, amount }),
  );
  it("takes the date from the message", () =>
    expect(parseQuickText("debited by 500.0 on date 01Dec26")?.date).toBe("2026-12-01"));
  it.each([
    "123456 is the OTP for payment of Rs 2,000. Do not share it.",
    "Rs 999 will be debited on 05-12-26 for your subscription",
    "Your transaction of Rs 100 failed",
  ])("ignores %s", (text) => expect(parseQuickText(text)).toBeNull());
});
