import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/core/auth/middleware";
import { pushInput, allowedPushEndpoint } from "./service";
export const reminderConfig = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async () => ({
    publicKey: process.env["VAPID_PUBLIC_KEY"] || "",
    configured: Boolean(
      process.env["VAPID_PUBLIC_KEY"] &&
      process.env["VAPID_PRIVATE_KEY"] &&
      process.env["VAPID_SUBJECT"] &&
      (process.env["JOB_SECRET"]?.length ?? 0) >= 32,
    ),
  }));
export const saveSubscription = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(pushInput)
  .handler(async ({ data, context }) => {
    if (!allowedPushEndpoint(data.endpoint)) throw new Error("Unsupported push delivery address.");
    const { getDb } = await import("@/core/db/client");
    const { pushSubscription } = await import("@/core/db/schema");
    const { eq } = await import("drizzle-orm");
    const db = await getDb();
    const existing = (
      await db
        .select()
        .from(pushSubscription)
        .where(eq(pushSubscription.endpoint, data.endpoint))
        .limit(1)
    )[0];
    if (existing && existing.userId !== context.userId)
      throw new Error(
        "This browser notification is registered to another account. Disable it there before registering here.",
      );
    await db
      .insert(pushSubscription)
      .values({
        id: crypto.randomUUID(),
        userId: context.userId,
        endpoint: data.endpoint,
        subscription: data,
      })
      .onConflictDoUpdate({
        target: pushSubscription.endpoint,
        set: { subscription: data },
        setWhere: eq(pushSubscription.userId, context.userId),
      });
    return { ok: true };
  });
export const removeSubscription = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ endpoint: z.string() }))
  .handler(async ({ data, context }) => {
    const { getDb } = await import("@/core/db/client");
    const { pushSubscription } = await import("@/core/db/schema");
    const { and, eq } = await import("drizzle-orm");
    await (
      await getDb()
    )
      .delete(pushSubscription)
      .where(
        and(
          eq(pushSubscription.userId, context.userId),
          eq(pushSubscription.endpoint, data.endpoint),
        ),
      );
    return { ok: true };
  });
export const testReminder = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .inputValidator(z.object({ endpoint: z.string() }))
  .handler(async ({ data, context }) => {
    const key = process.env["VAPID_PRIVATE_KEY"],
      pub = process.env["VAPID_PUBLIC_KEY"],
      subject = process.env["VAPID_SUBJECT"];
    if (!key || !pub || !subject) throw new Error("Push delivery is not configured.");
    const { getDb } = await import("@/core/db/client");
    const { pushSubscription } = await import("@/core/db/schema");
    const { and, eq } = await import("drizzle-orm");
    const subscription = (
      await (
        await getDb()
      )
        .select()
        .from(pushSubscription)
        .where(
          and(
            eq(pushSubscription.userId, context.userId),
            eq(pushSubscription.endpoint, data.endpoint),
          ),
        )
        .limit(1)
    )[0];
    if (!subscription) throw new Error("Enable this device's reminders first.");
    const { default: webpush } = await import("web-push");
    await webpush.sendNotification(
      pushInput.parse(subscription.subscription),
      JSON.stringify({
        title: "Artha",
        body: "Your evening expense reminder is connected.",
        url: "/dashboard",
      }),
      { vapidDetails: { publicKey: pub, privateKey: key, subject }, TTL: 60 },
    );
    return { ok: true };
  });
