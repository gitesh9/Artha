// A phone forwards bank messages; the person reviews them in a real browser.
import { BASE } from "./server.mjs";
import { openBrowser, sleep } from "./browser.mjs";

export async function checkMessages() {
  const b = await openBrowser();
  const results = [];
  const text = "document.querySelector('main').innerText";
  const check = async (name, ok, detail) => {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
    if (!ok)
      console.log(
        "      got: " + (detail ?? (await b.js(`${text}.replace(/\\s+/g,' ').slice(0,600)`))),
      );
  };
  const has = (value, ms = 20000) => b.until(`${text}.includes(${JSON.stringify(value)})`, ms);
  const send = async (key, body, type = "text/plain") => {
    const response = await fetch(`${BASE}/api/public/sms`, {
      method: "POST",
      headers: { "Content-Type": type, ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body,
    });
    const reply = await response.text();
    return `${response.status} ${reply}`;
  };
  const open = async (label, title) => {
    await b.click(label, "nav a");
    await b.until(b.heading(title));
  };
  const payment = "Rs.450.00 debited from A/c XX1234 to CAFE. UPI Ref 412345678901";
  try {
    await b.signUp();
    await b.until(b.heading("Overview"), 30000);
    await open("Accounts", "Accounts");
    await b.until("!!document.querySelector('input[name=opening]')");
    await b.fill("input:not([name=opening])", "Test Bank 1234");
    await b.fill("input[name=opening]", "10000");
    await b.click("Add account", "button");
    await b.until("document.body.innerText.includes('Test Bank 1234')");

    await open("Bank messages", "Bank messages");
    await b.until("[...document.querySelectorAll('button')].some(x=>x.textContent==='Create key')");
    await b.click("Create key", "button");
    await b.until("!!document.querySelector('main code.select-all.block')");
    const key = await b.js(
      "document.querySelector('main code.select-all.block').textContent.trim()",
    );

    let reply = await send(null, payment);
    await check("a message without a key is refused", reply.startsWith("401"), reply);
    reply = await send(`${key}x`, payment);
    await check("a wrong key is refused", reply.startsWith("401"), reply);
    reply = await send(key, payment);
    await check("a payment is accepted", reply.includes("added to review"), reply);
    reply = await send(key, payment);
    await check("a resend is not added twice", reply.includes("already received"), reply);
    reply = await send(key, "483920 is your OTP for Rs 500 on card XX1234. Do not share.");
    await check("an OTP is dropped", reply.includes("ignored"), reply);
    reply = await send(
      key,
      JSON.stringify({ message: "INR 2,000.00 credited to your account XX1234" }),
      "application/json",
    );
    await check("a JSON message is accepted", reply.includes("added to review"), reply);

    await open("Overview", "Overview");
    await open("Bank messages", "Bank messages");
    await check("both payments wait for review", await has("To review · 2"));
    await check("reference numbers are masked", await has("XXXX8901"));
    await check(
      "nothing is saved before confirming",
      await b.until(`${text}.includes('To review · 2')`, 1000),
    );

    await b.click("Add entry", "main button");
    await check("confirming removes it from the list", await has("To review · 1", 30000));
    await b.click("Dismiss", "main button");
    await check("dismissing removes the other", await has("No messages are waiting", 30000));
    await b.until("document.body.innerText.includes('no unsynced entries')", 45000);
    await open("Transactions", "Transactions");
    // Newest first, so the confirmed one is the credit sent last.
    await check("the confirmed entry is a transaction", await has("INR 2,000.00 credited"));

    await open("Bank messages", "Bank messages");
    reply = await send(key, payment);
    await check("a reviewed message stays out", reply.includes("already received"), reply);
    await open("Goals", "Goals");
    await check("planning pages still load", await has("Savings goals"));
    await open("Bank messages", "Bank messages");
    await b.until("[...document.querySelectorAll('button')].some(x=>x.textContent==='Turn off')");
    await b.click("Turn off", "button");
    await has("No key yet");
    await sleep(500);
    reply = await send(key, "Rs 10 debited from A/c XX1234");
    await check("turning off stops the key", reply.startsWith("401"), reply);
    await check("no page errors", b.errors.length === 0, b.errors.join(" | "));
  } finally {
    await b.close();
  }
  const passed = results.filter(Boolean).length;
  console.log(`${passed}/${results.length} passed`);
  return passed === results.length;
}
