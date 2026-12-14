/**
 * Stand-in for src/core/db/client.ts in local test builds only (see vite.config.ts).
 * A throwaway in-memory database, so speed and offline checks never touch real data.
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../../src/core/db/schema";
import type { Db } from "../../src/core/db/client";

export type { Db };

const holder = globalThis as unknown as { __arthaTestDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  holder.__arthaTestDb ??= (async () => {
    const db = drizzle(new PGlite(), { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    return db as unknown as Db;
  })();
  return holder.__arthaTestDb;
}
