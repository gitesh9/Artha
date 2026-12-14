import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/core/auth/middleware";
import { recordInput } from "./schema";
export const listPlanning = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { getDb } = await import("@/core/db/client");
    const { planningRepo } = await import("./repository");
    return planningRepo.list(await getDb(), context.userId);
  });
export const savePlanning = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(recordInput)
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client");
    const { planningRepo } = await import("./repository");
    const db = await getDb();
    if (data.payload.accountId) {
      const { accountsRepo } = await import("../accounts/repository");
      const account = (await accountsRepo.list(db, context.userId)).find(
        (a) => a.id === data.payload.accountId,
      );
      if (!account || account.currency !== data.payload.currency)
        throw new Error("Choose an owned account in the record's currency.");
    }
    if ((data.kind === "salary" || data.kind === "bill") && data.payload.amountMinor <= 0)
      throw new Error("Scheduled amounts must be positive.");
    if (data.kind === "salary" && !data.payload.accountId)
      throw new Error("Choose the salary credit account.");
    if (
      data.kind === "split" &&
      (data.payload.participants.length < 2 ||
        !data.payload.participants.includes(data.payload.payer) ||
        new Set(data.payload.participants).size !== data.payload.participants.length)
    )
      throw new Error("Choose at least two distinct participants and a payer from that list.");
    if (
      data.kind === "settlement" &&
      (!data.payload.from || !data.payload.to || data.payload.from === data.payload.to)
    )
      throw new Error("Choose distinct people for the settlement.");
    await planningRepo.save(db, context.userId, data);
    return { ok: true };
  });
export const removePlanning = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client");
    const { planningRepo } = await import("./repository");
    const db = await getDb();
    if ((await planningRepo.list(db, context.userId)).some((r) => r.payload.linkedId === data.id))
      throw new Error("Remove linked cashflows/contributions first.");
    await planningRepo.remove(db, context.userId, data.id);
    return { ok: true };
  });
export const finishBill = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client"),
      { closeBill } = await import("./bills.repository");
    await closeBill(await getDb(), context.userId, data.id);
    return { ok: true };
  });
export const finishSalary = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client"),
      { closeSalary } = await import("./salary.repository");
    await closeSalary(await getDb(), context.userId, data.id);
    return { ok: true };
  });
