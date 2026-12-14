// Planning access and suggestions, in a real browser with a throwaway database.
// Market prices come from the live public service.
import { openBrowser, sleep } from "./browser.mjs";

export async function checkAdvice() {
  delete process.env.ADVICE_ACCESS;
  delete process.env.OPENROUTER_API_KEY;
  const b = await openBrowser();
  const results = [];
  const text = "document.querySelector('main').innerText";
  const check = async (name, ok) => {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
    if (!ok) console.log("      got: " + (await b.js(`${text}.replace(/\\s+/g,' ').slice(0,600)`)));
  };
  const has = (value, ms = 20000) => b.until(`${text}.includes(${JSON.stringify(value)})`, ms);
  const openPlanning = async () => {
    await b.click("Overview", "nav a");
    await b.until(b.heading("Overview"));
    await b.click("Planning lab", "nav a,nav button");
    await b.until(b.heading("Planning lab"));
  };
  try {
    await b.signUp();
    await b.until(b.heading("Overview"), 30000);
    await check(
      "menu shows Planning as locked",
      await b.until("!!document.querySelector('nav button[aria-disabled=true]')"),
    );
    await openPlanning();
    await check("locked page explains how to get access", await has("send this access ID"));
    await check(
      "locked page shows no calculator or suggestions",
      !(await b.js(`${text}.includes('spare money') || ${text}.includes('Goal budget')`)),
    );
    const id = await b.js("document.querySelector('main .select-all').textContent");

    await b.click("Accounts", "nav a");
    await b.until("!!document.querySelector('input[name=opening]')");
    await b.fill("input:not([name=opening])", "Test Bank");
    await b.fill("input[name=opening]", "500000");
    await b.click("Add account", "button");
    await b.until("document.body.innerText.includes('Test Bank')");
    await b.click("Overview", "nav a");
    await b.until(b.heading("Overview"));
    await b.click("Add entry", "header button");
    await b.until("!!document.querySelector('#amount')");
    await b.fill("#amount", "30000");
    await sleep(200);
    await b.click("Save", "[role=dialog] button");
    await b.until("document.body.innerText.includes('no unsynced entries')", 30000);

    process.env.ADVICE_ACCESS = id;
    await b.go("/dashboard");
    await b.unlock();
    await check(
      "once invited the menu link is enabled",
      await b.until("!!document.querySelector('nav a[href=\"/planner\"]')", 30000),
    );
    await openPlanning();
    await check("plan shows the emergency fund step", await has("Emergency fund"));
    await check("plan shows reasons", await has("Six months of your recent spending"));
    await check("market figures load", await has("Large Indian companies", 30000));
    await check("calculator is still there", await has("Goal budget"));
    await b.click("Explain in plain words", "button");
    await check("without an AI key it says so", await has("AI explanations are not configured"));
    console.log(await b.js(`${text}.split('How the market has behaved')[1]?.slice(0,700)`));
    await check("no page errors", b.errors.length === 0);
  } finally {
    await b.close();
  }
  const passed = results.filter(Boolean).length;
  console.log(`${passed}/${results.length} passed`);
  return passed === results.length;
}
