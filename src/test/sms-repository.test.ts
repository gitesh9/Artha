import { describe, expect, it, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "@/core/db/client";
import { user } from "@/core/db/schema";
import { planningRepo } from "@/features/planning/repository";
import { smsRepo } from "@/features/sms/repository";
import { readBankMessage } from "@/features/sms/service";

const message = "Rs 90 debited from A/c XX1234 to CAFE";
const suggestion = readBankMessage(message, "2026-12-14")!;
let db: Db;

beforeAll(async () => {
  const local = drizzle(new PGlite());
  await migrate(local, { migrationsFolder: "./drizzle" });
  db = local as unknown as Db;
  for (const id of ["one", "two"])
    await db.insert(user).values({ id, name: id, email: `${id}@example.test` });
});

describe("message storage", () => {
  it("accepts only the current key of its own account", async () => {
    const first = await smsRepo.createKey(db, "one");
    expect(await smsRepo.owner(db, first)).toBe("one");
    const second = await smsRepo.createKey(db, "one");
    expect(await smsRepo.owner(db, first)).toBeNull();
    const forged = `${Buffer.from("two").toString("base64url")}.${second.split(".")[1]}`;
    expect(await smsRepo.owner(db, forged)).toBeNull();
    await smsRepo.removeKey(db, "one");
    expect(await smsRepo.owner(db, second)).toBeNull();
  });
  it("keeps one copy, stays private and does not return once reviewed", async () => {
    expect(await smsRepo.add(db, "one", message, suggestion)).toBe(true);
    expect(await smsRepo.add(db, "one", message, suggestion)).toBe(false);
    const [waiting] = await smsRepo.waiting(db, "one");
    expect(await smsRepo.waiting(db, "two")).toEqual([]);
    await smsRepo.finish(db, "two", waiting!.id);
    expect(await smsRepo.waiting(db, "one")).toHaveLength(1);
    await smsRepo.finish(db, "one", waiting!.id);
    expect(await smsRepo.waiting(db, "one")).toEqual([]);
    expect(await smsRepo.add(db, "one", message, suggestion)).toBe(false);
  });
  it("leaves planning records readable", async () => {
    await smsRepo.createKey(db, "one");
    await expect(planningRepo.list(db, "one")).resolves.toEqual([]);
  });
});
