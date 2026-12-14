/** Turns a forwarded bank message into a suggestion to review. Nothing here saves money data. */
import { parseQuickText } from "@/features/imports/sms";

export const MAX_MESSAGE = 1000;

/** Offers and reminders mention money too; a real transaction also names what moved it. */
const MOVED = /\b(debited|credited|spent|paid|withdrawn|received|sent|deposited|purchase|used)\b/i;
const VIA = /\b(a\/c|ac|acct|account|card|upi|bank|wallet|neft|imps|rtgs|ref\s?no|refno)\b/i;

/** Long digit runs (account, card, reference and phone numbers) keep only their last four. */
export const maskNumbers = (text: string) =>
  text.replace(/\d(?:[ -]?\d){7,}/g, (run) => `XXXX${run.replace(/\D/g, "").slice(-4)}`);

export function readBankMessage(message: string, todayIndia: string) {
  const text = message.replace(/\s+/g, " ").trim().slice(0, MAX_MESSAGE);
  if (!MOVED.test(text) || !VIA.test(text)) return null;
  const parsed = parseQuickText(text);
  if (!parsed) return null;
  return {
    amount: parsed.amount,
    kind: parsed.kind,
    category: parsed.category,
    // A date in the future is a due date or a misreading.
    date: parsed.date && parsed.date <= todayIndia ? parsed.date : todayIndia,
    note: maskNumbers(text).slice(0, 180),
    last4: text.match(/(?:a\/c|ac|acct|account|card)\D{0,12}?[x*]*(\d{4})\b/i)?.[1] ?? "",
  };
}

export const todayInIndia = (now: Date) =>
  new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Accepts JSON, a form field or plain text, since forwarding apps differ. */
export function messageFrom(contentType: string, body: string): string {
  const pick = (get: (key: string) => unknown) =>
    ["message", "text", "body", "msg"].map(get).find((v) => typeof v === "string" && v) as
      string | undefined;
  if (contentType.includes("json")) {
    try {
      const data = JSON.parse(body) as Record<string, unknown>;
      return pick((key) => data[key]) ?? "";
    } catch {
      // Some apps paste the message into JSON without escaping it.
      return body;
    }
  }
  if (contentType.includes("x-www-form-urlencoded")) {
    const form = new URLSearchParams(body);
    return pick((key) => form.get(key)) ?? body;
  }
  return body;
}
