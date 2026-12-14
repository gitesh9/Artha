import { describe, expect, it } from "vitest";
import { maskNumbers, messageFrom, readBankMessage, todayInIndia } from "@/features/sms/service";

const today = "2026-12-14";

describe("forwarded bank messages", () => {
  it("reads a payment, masks long numbers and notes the account ending", () => {
    expect(
      readBankMessage(
        "Rs.500.00 debited from A/c XX1234 on 12-12-26 to SHOP. UPI Ref 412345678901",
        today,
      ),
    ).toEqual({
      amount: 500,
      kind: "expense",
      category: "Other",
      date: "2026-12-12",
      note: "Rs.500.00 debited from A/c XX1234 on 12-12-26 to SHOP. UPI Ref XXXX8901",
      last4: "1234",
    });
  });
  it.each([
    "483920 is your OTP for Rs 500 on your card. Do not share.",
    "Get Rs 500 cashback on your next card swipe! Offer ends soon.",
    "Your card bill of Rs 4,000 will be debited on 20-12-26",
    "I paid Rs 200 for lunch, send it when you can",
  ])("drops %s", (text) => expect(readBankMessage(text, today)).toBeNull());
  it("does not take a future date", () =>
    expect(readBankMessage("INR 10 spent on card XX9999 on 01-01-27", today)?.date).toBe(today));
  it("hides card numbers written with spaces", () =>
    expect(maskNumbers("card 4111 1111 1111 1234")).toBe("card XXXX1234"));
  it("uses India's date", () =>
    expect(todayInIndia(new Date("2026-12-14T20:00:00Z"))).toBe("2026-12-15"));
  it.each([
    ["application/json", '{"message":"hello"}', "hello"],
    ["application/x-www-form-urlencoded", "text=hello", "hello"],
    ["text/plain", "hello", "hello"],
    ["application/json", '{"message":"say "hi""}', '{"message":"say "hi""}'],
    ["application/json", "{}", ""],
  ])("takes the message from %s %s", (type, body, expected) =>
    expect(messageFrom(type, body)).toBe(expected),
  );
});
