/**
 * Stored in the finance_record table under kinds that planning ignores. A personal
 * key is kept only as a hash. Reviewed messages keep their id so resends stay out.
 */
import { and, eq } from "drizzle-orm";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { financeRecord } from "@/core/db/schema";
import type { Db } from "@/core/db/client";
import type { readBankMessage } from "./service";

const KEY_KIND = "sms-key";
const MESSAGE_KIND = "sms-message";
export const MAX_WAITING = 300;

export type Suggestion = NonNullable<ReturnType<typeof readBankMessage>>;
export type Waiting = Suggestion & { id: string; clientId: string; receivedAt: string };
type Stored = (Suggestion & { clientId: string; receivedAt: string; done: false }) | { done: true };

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const keyId = (userId: string) => `${KEY_KIND}:${userId}`;

export const smsRepo = {
  async createKey(db: Db, userId: string) {
    const key = `${Buffer.from(userId).toString("base64url")}.${randomBytes(32).toString("base64url")}`;
    const payload = { hash: sha(key) };
    await db
      .insert(financeRecord)
      .values({ id: keyId(userId), userId, kind: KEY_KIND, payload })
      .onConflictDoUpdate({
        target: financeRecord.id,
        set: { payload, updatedAt: new Date() },
        setWhere: eq(financeRecord.userId, userId),
      });
    return key;
  },
  async hasKey(db: Db, userId: string) {
    const rows = await db
      .select({ id: financeRecord.id })
      .from(financeRecord)
      .where(and(eq(financeRecord.userId, userId), eq(financeRecord.kind, KEY_KIND)));
    return rows.length > 0;
  },
  removeKey: (db: Db, userId: string) =>
    db
      .delete(financeRecord)
      .where(and(eq(financeRecord.userId, userId), eq(financeRecord.kind, KEY_KIND))),
  /** The account a presented key belongs to, or null. */
  async owner(db: Db, key: string): Promise<string | null> {
    const userId = Buffer.from(key.split(".")[0] ?? "", "base64url").toString();
    if (!userId) return null;
    const [row] = await db
      .select()
      .from(financeRecord)
      .where(and(eq(financeRecord.id, keyId(userId)), eq(financeRecord.kind, KEY_KIND)));
    const saved = (row?.payload as { hash?: string } | undefined)?.hash;
    if (!saved) return null;
    return timingSafeEqual(Buffer.from(saved), Buffer.from(sha(key))) ? userId : null;
  },
  async waiting(db: Db, userId: string): Promise<Waiting[]> {
    const rows = await db
      .select()
      .from(financeRecord)
      .where(and(eq(financeRecord.userId, userId), eq(financeRecord.kind, MESSAGE_KIND)));
    return rows
      .flatMap((row) => {
        const payload = row.payload as Stored;
        if (payload.done) return [];
        const { done: _done, ...rest } = payload;
        return [{ ...rest, id: row.id }];
      })
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  },
  async add(db: Db, userId: string, message: string, suggestion: Suggestion) {
    // The same text sent twice (a retry) is one message.
    const id = `${MESSAGE_KIND}:${userId}:${sha(message.replace(/\s+/g, " ").trim())}`;
    const payload: Stored = {
      ...suggestion,
      clientId: randomUUID(),
      receivedAt: new Date().toISOString(),
      done: false,
    };
    const added = await db
      .insert(financeRecord)
      .values({ id, userId, kind: MESSAGE_KIND, payload })
      .onConflictDoNothing()
      .returning({ id: financeRecord.id });
    return added.length > 0;
  },
  /** Drops the message text, keeping only the fact that it was dealt with. */
  finish: (db: Db, userId: string, id: string) =>
    db
      .update(financeRecord)
      .set({ payload: { done: true }, updatedAt: new Date() })
      .where(
        and(
          eq(financeRecord.id, id),
          eq(financeRecord.userId, userId),
          eq(financeRecord.kind, MESSAGE_KIND),
        ),
      ),
};
