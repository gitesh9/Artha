/** Reads an amount, direction and date out of a bank SMS or a short typed note. */
import { parseAmount, parseStatementDate } from "./service";

const NOT_A_PAYMENT =
  /\b(otp|one[- ]time (password|pin)|verification code|will be (auto[- ])?debited|will be deducted|has requested|requesting|declined|failed|unsuccessful)\b/i;
const NUMBER = String.raw`(\d[\d,]*(?:\.\d{1,2})?)`;
const AMOUNTS = [
  new RegExp(String.raw`(?:₹|\bINR\b|\bRs\b\.?)\s*${NUMBER}`, "gi"),
  new RegExp(
    String.raw`\b(?:spent|paid|received|credited|debited|sent|withdrawn|deposited)\b(?:\s+(?:by|with|for|of))?\s+${NUMBER}(?![-/\d])`,
    "gi",
  ),
];
/** Words that show a figure is what is left or allowed, not what moved. */
const NOT_MOVED = /(bal|balance|limit|lmt|available|avl|outstanding)\b[^\d]{0,20}$/i;
const OUT = /\b(debited|debit|spent|paid|sent|withdrawn|purchase|used|deducted)\b/i;
const IN = /\b(credited|received|deposited|refund(ed)?|salary|cashback)\b|\b(paid|sent) you\b/i;
const SMS_DATE =
  /\b(\d{1,2}[-/ ]?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/ ,]*\d{2,4}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/i;

export function parseQuickText(text: string) {
  if (NOT_A_PAYMENT.test(text)) return null;
  const found = AMOUNTS.flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match) => ({
      at: match.index,
      value: match[1] ?? "",
      before: text.slice(0, match.index),
    })),
  )
    .filter((candidate) => !NOT_MOVED.test(candidate.before))
    .sort((a, b) => a.at - b.at)[0];
  const amount = parseAmount(found?.value ?? "");
  if (!amount || amount <= 0) return null;
  // "Debit card" and "credit card" name the card, not the direction.
  const words = text.replace(/\b(credit|debit) card\b/gi, "card");
  const out = words.search(OUT);
  const income = words.search(IN);
  return {
    amount,
    kind: income >= 0 && (out < 0 || income <= out) ? ("income" as const) : ("expense" as const),
    date: parseStatementDate(text.match(SMS_DATE)?.[1] ?? "", "DMY"),
    note: text.trim().slice(0, 200),
    category: /lunch|food|dinner|coffee/i.test(text) ? "Food" : "Other",
  };
}
