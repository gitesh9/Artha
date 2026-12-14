import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "@/core/db/client";
import { moneyAccount, transaction, user } from "@/core/db/schema";
import { mergePages, tagSummary } from "@/features/transactions/paging";
import { transactionsRepo } from "@/features/transactions/repository";

let db: Db;
beforeAll(async () => {
  const local = drizzle(new PGlite());
  await migrate(local, { migrationsFolder: "./drizzle" });
  db = local as unknown as Db;
  await db.insert(user).values({ id: "u", name: "u", email: "u@example.test" });
  await db
    .insert(moneyAccount)
    .values({ id: "a", userId: "u", name: "a", type: "bank", currency: "INR" });
  // Same date and creation time for many rows, as a statement import produces.
  await db.insert(transaction).values(
    Array.from({ length: 250 }, (_, i) => ({
      id: `t-${String(i).padStart(3, "0")}`,
      userId: "u",
      accountId: "a",
      kind: "expense",
      amountMinor: 100,
      currency: "INR",
      category: "Other",
      occurredOn: "2026-12-01",
    })),
  );
});

describe("history pages", () => {
  it("cover every entry once", async () => {
    const pages = await Promise.all(
      [0, 100, 200].map((offset) => transactionsRepo.page(db, "u", {}, offset, 100)),
    );
    expect(pages.map((p) => p.length)).toEqual([100, 100, 50]);
    expect(new Set(pages.flat().map((r) => r.id)).size).toBe(250);
    expect(await transactionsRepo.count(db, "u", {})).toBe(250);
  });
  it("count only the owner's matching entries", async () => {
    expect(await transactionsRepo.count(db, "someone-else", {})).toBe(0);
    expect(await transactionsRepo.count(db, "u", { kind: "income" })).toBe(0);
  });
  it("show a row once if it moves between pages", () =>
    expect(mergePages([{ rows: [{ id: "1" }, { id: "2" }] }, { rows: [{ id: "2" }] }])).toEqual([
      { id: "1" },
      { id: "2" },
    ]));
  it("total a tag over everything, by month and currency, ignoring income", () => {
    const row = (kind: string, occurredOn: string, amountMinor: number) => ({
      kind,
      currency: "INR",
      amountMinor,
      occurredOn,
    });
    expect(
      tagSummary([
        row("expense", "2026-12-02", 5),
        row("expense", "2026-11-30", 7),
        row("income", "2026-12-02", 99),
      ]),
    ).toEqual({
      totals: [{ currency: "INR", amountMinor: 12 }],
      months: [
        { month: "2026-11", currency: "INR", amountMinor: 7 },
        { month: "2026-12", currency: "INR", amountMinor: 5 },
      ],
    });
  });
});
