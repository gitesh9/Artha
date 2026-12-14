import { and, eq, gt } from "drizzle-orm";
import { atomicWrite } from "@/core/db/atomic.server";
import type { Db } from "@/core/db/client";
import { sharedGroup, groupMember, groupInvite, groupEntry, user } from "@/core/db/schema";
import { payloadSchema } from "../planning/schema";
import { assertParticipants, hashInvite } from "./service";
export const groupsRepo = {
  async member(db: Db, userId: string, groupId: string, ownerOnly = false) {
    const [group] = await db.select().from(sharedGroup).where(eq(sharedGroup.id, groupId));
    if (!group) throw new Error("Group unavailable");
    if (group.ownerId === userId) return group;
    if (!ownerOnly) {
      const [member] = await db
        .select()
        .from(groupMember)
        .where(
          and(
            eq(groupMember.groupId, groupId),
            eq(groupMember.userId, userId),
            eq(groupMember.approved, true),
          ),
        );
      if (member) return group;
    }
    throw new Error("Group unavailable");
  },
  async list(db: Db, userId: string) {
    const memberships = await db
      .select({ group: sharedGroup })
      .from(groupMember)
      .innerJoin(sharedGroup, eq(groupMember.groupId, sharedGroup.id))
      .where(and(eq(groupMember.userId, userId), eq(groupMember.approved, true)));
    return memberships.map((r) => r.group);
  },
  async detail(db: Db, userId: string, groupId: string) {
    const group = await this.member(db, userId, groupId);
    const members = await db
      .select({ userId: groupMember.userId, name: user.name, approved: groupMember.approved })
      .from(groupMember)
      .innerJoin(user, eq(user.id, groupMember.userId))
      .where(
        and(
          eq(groupMember.groupId, groupId),
          ...(group.ownerId === userId ? [] : [eq(groupMember.approved, true)]),
        ),
      );
    const entries = await db.select().from(groupEntry).where(eq(groupEntry.groupId, groupId));
    return {
      group,
      members,
      entries: entries.map((e) => ({ ...e, payload: payloadSchema.parse(e.payload) })),
    };
  },
  async create(db: Db, userId: string, name: string, currency: string) {
    const id = crypto.randomUUID();
    await atomicWrite(db, (tx) => [
      tx.insert(sharedGroup).values({ id, ownerId: userId, name, currency }),
      tx
        .insert(groupMember)
        .values({ id: crypto.randomUUID(), groupId: id, userId, approved: true }),
    ]);
    return { id };
  },
  async invite(db: Db, userId: string, groupId: string) {
    await this.member(db, userId, groupId, true);
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)))
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("");
    const tokenHash = await hashInvite(token);
    await db
      .insert(groupInvite)
      .values({ tokenHash, groupId, expiresAt: new Date(Date.now() + 7 * 86400000) });
    return { token };
  },
  async request(db: Db, userId: string, token: string) {
    const [invite] = await db
      .select()
      .from(groupInvite)
      .where(
        and(
          eq(groupInvite.tokenHash, await hashInvite(token)),
          gt(groupInvite.expiresAt, new Date()),
        ),
      );
    if (!invite) throw new Error("Invitation is invalid or expired");
    await db
      .insert(groupMember)
      .values({ id: crypto.randomUUID(), groupId: invite.groupId, userId, approved: false })
      .onConflictDoNothing();
  },
  async approve(db: Db, userId: string, groupId: string, memberId: string, approve: boolean) {
    const g = await this.member(db, userId, groupId, true);
    if (g.ownerId === memberId) throw new Error("Owner membership cannot be removed");
    if (approve)
      await db
        .update(groupMember)
        .set({ approved: true })
        .where(and(eq(groupMember.groupId, groupId), eq(groupMember.userId, memberId)));
    else
      await db
        .delete(groupMember)
        .where(and(eq(groupMember.groupId, groupId), eq(groupMember.userId, memberId)));
  },
  async save(
    db: Db,
    userId: string,
    input: { id: string; groupId: string; kind: "split" | "settlement"; payload: zPayload },
  ) {
    const group = await this.member(db, userId, input.groupId);
    const members = await db
      .select({ id: groupMember.userId })
      .from(groupMember)
      .where(and(eq(groupMember.groupId, input.groupId), eq(groupMember.approved, true)));
    assertParticipants(
      input.kind,
      input.payload,
      members.map((m) => m.id),
      group.currency,
    );
    const [previous] = await db.select().from(groupEntry).where(eq(groupEntry.id, input.id));
    if (previous) {
      if (
        previous.groupId === input.groupId &&
        previous.createdBy === userId &&
        JSON.stringify(previous.payload) === JSON.stringify(input.payload)
      )
        return;
      throw new Error("Entry already exists; refresh before trying again");
    }
    await db.insert(groupEntry).values({ ...input, createdBy: userId });
  },
  async remove(db: Db, userId: string, groupId: string, id: string) {
    const group = await this.member(db, userId, groupId);
    await db
      .delete(groupEntry)
      .where(
        and(
          eq(groupEntry.groupId, groupId),
          eq(groupEntry.id, id),
          ...(group.ownerId === userId ? [] : [eq(groupEntry.createdBy, userId)]),
        ),
      );
  },
};
type zPayload = ReturnType<typeof payloadSchema.parse>;
