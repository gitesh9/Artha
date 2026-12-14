import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { reminderConfig, saveSubscription, removeSubscription, testReminder } from "./functions";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
export function ReminderSettings() {
  const config = useServerFn(reminderConfig),
    save = useServerFn(saveSubscription),
    remove = useServerFn(removeSubscription),
    test = useServerFn(testReminder);
  const [permission, setPermission] = useState("Checking…"),
    [subscription, setSubscription] = useState<PushSubscription | null>(null),
    [ready, setReady] = useState(false),
    [publicKey, setPublicKey] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    if (
      !("Notification" in window) ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      setPermission("Not supported by this browser");
      return;
    }
    setPermission(Notification.permission);
    void config()
      .then(async (v) => {
        if (!active) return;
        setReady(v.configured);
        setPublicKey(v.publicKey);
        const registration = await navigator.serviceWorker.getRegistration();
        if (active) setSubscription((await registration?.pushManager.getSubscription()) ?? null);
      })
      .catch(() => setMessage("Reminder settings could not load. Reconnect and retry."));
    return () => {
      active = false;
    };
  }, [config]);
  async function change(enabled: boolean) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (!enabled && subscription) {
        await remove({ data: { endpoint: subscription.endpoint } });
        await subscription.unsubscribe();
        setSubscription(null);
        setMessage("Evening reminders disabled on this device.");
        return;
      }
      const granted = await Notification.requestPermission();
      setPermission(granted);
      if (granted !== "granted")
        throw new Error("Allow notifications in browser settings to receive reminders.");
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration)
        throw new Error("Visit the deployed HTTPS app; reminders are unavailable in this preview.");
      const pad = "=".repeat((4 - (publicKey.length % 4)) % 4),
        raw = atob((publicKey + pad).replace(/-/g, "+").replace(/_/g, "/"));
      const applicationServerKey = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      const sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
      try {
        await save({
          data: {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime,
            keys: {
              p256dh: sub.toJSON().keys?.["p256dh"] ?? "",
              auth: sub.toJSON().keys?.["auth"] ?? "",
            },
          },
        });
      } catch (e) {
        await sub.unsubscribe();
        throw e;
      }
      setSubscription(sub);
      setMessage("Subscribed for 8 PM Asia/Kolkata. Hosting must have the scheduled job enabled.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not update reminders. Retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor="evening-reminders" className="text-sm">
          Evening reminder · 8 PM Asia/Kolkata
        </label>
        <Switch
          id="evening-reminders"
          checked={Boolean(subscription)}
          disabled={busy || !ready}
          onCheckedChange={(v) => void change(v)}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Permission: {permission}.{" "}
        {!ready
          ? "Delivery keys or scheduled-job authorization are not configured."
          : "Browser and hosting determine delivery; notifications contain no amounts."}
      </p>
      <Button
        variant="outline"
        disabled={!subscription || busy}
        onClick={async () => {
          if (!subscription) return;
          setBusy(true);
          try {
            await test({ data: { endpoint: subscription.endpoint } });
            setMessage("Test sent to the push service; check this device's notifications.");
          } catch {
            setMessage("Test delivery failed. Check the hosting delivery settings and retry.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Send test notification
      </Button>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
