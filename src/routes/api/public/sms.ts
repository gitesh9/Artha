import { createFileRoute } from "@tanstack/react-router";

const reply = (status: number, result: string) =>
  Response.json({ status: result }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Where a phone forwards bank messages. The personal key only allows adding to
 * that person's review list: it cannot read anything or create a transaction.
 */
export const Route = createFileRoute("/api/public/sms")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = request.headers.get("Authorization")?.match(/^Bearer\s+(\S{20,300})$/i)?.[1];
        if (!key) return reply(401, "unauthorized");
        if (Number(request.headers.get("Content-Length") ?? 0) > 10_000)
          return reply(413, "too long");
        const { getDb } = await import("@/core/db/client");
        const { smsRepo, MAX_WAITING } = await import("@/features/sms/repository");
        const { messageFrom, readBankMessage, todayInIndia } =
          await import("@/features/sms/service");
        const db = await getDb();
        const userId = await smsRepo.owner(db, key);
        if (!userId) return reply(401, "unauthorized");
        const body = (await request.text()).slice(0, 10_000);
        const message = messageFrom(request.headers.get("Content-Type") ?? "", body);
        const suggestion = readBankMessage(message, todayInIndia(new Date()));
        // OTPs, offers and anything unreadable are dropped, never stored.
        if (!suggestion) return reply(200, "ignored");
        if ((await smsRepo.waiting(db, userId)).length >= MAX_WAITING)
          return reply(429, "review list is full");
        const added = await smsRepo.add(db, userId, message, suggestion);
        return reply(200, added ? "added to review" : "already received");
      },
    },
  },
});
