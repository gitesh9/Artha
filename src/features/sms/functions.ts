import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/core/auth/middleware";

async function store() {
  const { getDb } = await import("@/core/db/client");
  const { smsRepo } = await import("./repository");
  return { db: await getDb(), smsRepo };
}

export const getMessages = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { db, smsRepo } = await store();
    return {
      connected: await smsRepo.hasKey(db, context.userId),
      waiting: await smsRepo.waiting(db, context.userId),
    };
  });

/** The key is returned once, here; only its hash is kept. */
export const createSmsKey = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { db, smsRepo } = await store();
    return { key: await smsRepo.createKey(db, context.userId) };
  });

export const removeSmsKey = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { db, smsRepo } = await store();
    await smsRepo.removeKey(db, context.userId);
    return { ok: true };
  });

export const finishMessage = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ id: z.string().max(200) }))
  .handler(async ({ data, context }) => {
    const { db, smsRepo } = await store();
    await smsRepo.finish(db, context.userId, data.id);
    return { ok: true };
  });
