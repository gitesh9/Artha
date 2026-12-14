// Signs in a person with recognisable data and records the server calls the app makes.
import { randomUUID } from "node:crypto";
import { BASE } from "./server.mjs";
import { openBrowser, sleep } from "./browser.mjs";

export const SECRETS = ["ZZBANK", "ZZNOTE", "ZZGOAL", "ZZCIRCLE"];
const PAGES = [
  ["Overview", "Overview"],
  ["Insights", "Insights"],
  ["Transactions", "Transactions"],
  ["Calendar", "Calendar"],
  ["Budgets", "Budgets"],
  ["Accounts", "Accounts"],
  ["Wealth", "Wealth"],
  ["Bank messages", "Bank messages"],
  ["Import", "Import"],
  ["Settings", "Settings"],
];

export async function captureSession() {
  const b = await openBrowser();
  const calls = new Map();
  b.onEvent((message) => {
    if (message.method !== "Network.requestWillBeSent") return;
    const { url, method, headers, postData } = message.params.request;
    if (url.includes("/_serverFn/"))
      calls.set(`${method} ${url} ${postData ?? ""}`, { url, method, headers, body: postData });
  });
  const visit = async (label, title) => {
    await b.click(label, "nav a");
    await b.until(b.heading(title));
    await sleep(900);
  };
  try {
    await b.signUp();
    await b.until(b.heading("Overview"), 30000);
    await visit("Accounts", "Accounts");
    await b.until("!!document.querySelector('input[name=opening]')");
    await b.fill("input:not([name=opening])", "ZZBANK");
    await b.fill("input[name=opening]", "987654");
    await b.click("Add account", "button");
    await b.until("document.body.innerText.includes('ZZBANK')");
    await visit("Overview", "Overview");
    await b.click("Add entry", "header button");
    await b.until("!!document.querySelector('#amount')");
    await b.fill("#amount", "4321");
    await b.fill("#note", "ZZNOTE");
    await sleep(200);
    await b.click("Save", "[role=dialog] button");
    await b.until("document.body.innerText.includes('no unsynced entries')", 30000);

    await visit("Goals", "Goals");
    await b.until("!!document.querySelector('input[name=target]')");
    await b.fill("input[name=name]", "ZZGOAL");
    await b.fill("input[name=target]", "100000");
    await b.click("Add goal", "button");
    await b.until("document.querySelector('main').innerText.includes('ZZGOAL')");

    for (const [label, title] of PAGES) await visit(label, title);
    await visit("Bank messages", "Bank messages");
    await b.click("Create key", "button");
    await sleep(1500);

    const cookies = (await b.send("Network.getCookies", { urls: [BASE] })).result.cookies;
    return {
      calls: [...calls.values()],
      cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; "),
      flags: cookies.map((c) => ({ name: c.name, httpOnly: c.httpOnly, sameSite: c.sameSite })),
      errors: b.errors,
    };
  } finally {
    await b.close();
  }
}

export async function signUpByApi(name = "Other Person") {
  const email = `other-${Date.now()}@example.test`;
  const password = `Aa1!${randomUUID()}`;
  const response = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ name, email, password }),
  });
  const cookie = response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  return { email, password, cookie };
}

/** Repeats a recorded call, optionally as someone else. */
export async function replay(call, { cookie, origin = BASE } = {}) {
  const headers = {};
  for (const [key, value] of Object.entries(call.headers))
    if (!/^(cookie|origin|referer|sec-|host|content-length)/i.test(key)) headers[key] = value;
  if (cookie) headers.cookie = cookie;
  headers.origin = origin;
  headers["sec-fetch-site"] = origin === BASE ? "same-origin" : "cross-site";
  const response = await fetch(call.url, { method: call.method, headers, body: call.body });
  return { status: response.status, text: await response.text() };
}
