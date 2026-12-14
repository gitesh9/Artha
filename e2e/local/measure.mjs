// Speed measurement on a simulated mid-range phone: slower CPU, 150 ms per request.
import { writeFile } from "node:fs/promises";
import { BASE } from "./server.mjs";
import { openBrowser, sleep } from "./browser.mjs";

export const CONDITIONS = { latencyMs: 150, cpuSlowdown: 4, seededEntries: 3000, rounds: 3 };
const PAGES = [
  ["Transactions", "Transactions"],
  ["Insights", "Insights"],
  ["Calendar", "Calendar"],
  ["Budgets", "Budgets"],
  ["Accounts", "Accounts"],
  ["Wealth", "Wealth"],
  ["Import", "Import"],
  ["Bills & EMIs", "Bills"],
  ["Overview", "Overview"],
];
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

export async function measure(label) {
  const b = await openBrowser();
  const requests = new Map();
  b.onEvent(({ method, params }) => {
    if (method === "Network.requestWillBeSent")
      requests.set(params.requestId, { url: params.request.url, bytes: 0 });
    if (method === "Network.loadingFinished" && requests.has(params.requestId))
      requests.get(params.requestId).bytes = params.encodedDataLength;
  });
  const serverCalls = () => {
    const calls = [...requests.values()].filter((r) => r.url.includes("/_serverFn/"));
    return { count: calls.length, kb: Math.round(calls.reduce((s, r) => s + r.bytes, 0) / 1024) };
  };
  /** Run an action and time it until the page shows the result. */
  const timed = async (action, done, ms = 60000) => {
    requests.clear();
    await b.js(`window.__blocked = 0; if (!window.__observing) { window.__observing = true;
      new PerformanceObserver(l => l.getEntries().forEach(e => window.__blocked += e.duration))
        .observe({ type: 'longtask' }); }`);
    const start = performance.now();
    await action();
    if (!(await b.until(done, ms, 25))) throw new Error(`Timed out waiting for ${done}`);
    const elapsed = Math.round(performance.now() - start);
    await sleep(300);
    const blocked = Math.round((await b.js("window.__blocked ?? 0")) || 0);
    return { ms: elapsed, blockedMs: blocked, ...serverCalls() };
  };
  const result = { label, date: new Date().toISOString(), conditions: CONDITIONS };
  try {
    await b.signUp();
    await b.until(b.heading("Overview"), 30000);
    await fetch(`${BASE}/__seed?count=${CONDITIONS.seededEntries}`);
    await b.until("navigator.serviceWorker.ready.then(()=>true)", 45000);
    await fetch(`${BASE}/__latency?ms=${CONDITIONS.latencyMs}`);
    await b.send("Emulation.setCPUThrottlingRate", { rate: CONDITIONS.cpuSlowdown });

    const reload = [];
    const unlocked = [];
    for (let i = 0; i < CONDITIONS.rounds; i++) {
      reload.push(
        await timed(() => b.send("Page.reload"), "!!document.querySelector('#device-passphrase')"),
      );
      unlocked.push(await timed(b.unlock, b.heading("Overview")));
      await sleep(12000); // let background loading finish before navigating
    }
    const pick = (runs) => ({
      ms: median(runs.map((r) => r.ms)),
      blockedMs: median(runs.map((r) => r.blockedMs)),
      count: median(runs.map((r) => r.count)),
      kb: median(runs.map((r) => r.kb)),
    });
    result.reopen = pick(reload);
    result.unlock = pick(unlocked);

    const visits = new Map(PAGES.map(([name]) => [name, []]));
    for (let i = 0; i < CONDITIONS.rounds; i++) {
      for (const [name, title] of PAGES)
        visits.get(name).push(await timed(() => b.click(name, "nav a"), b.heading(title)));
    }
    result.pages = Object.fromEntries([...visits].map(([name, runs]) => [name, pick(runs)]));
    result.openAddEntry = await timed(
      () => b.click("Add entry", "header button"),
      "!!document.querySelector('#amount')",
    );
    await b.fill("#amount", "99");
    await sleep(200);
    result.saveEntry = await timed(
      () => b.click("Save", "[role=dialog] button"),
      "!document.querySelector('#amount')",
    );
  } finally {
    await b.close();
  }
  console.log("\nstep                 ms   busy ms  server calls  KB");
  const row = (name, r) =>
    console.log(
      `${name.padEnd(18)}${String(r.ms).padStart(6)}${String(r.blockedMs).padStart(9)}${String(r.count).padStart(10)}${String(r.kb).padStart(10)}`,
    );
  row("Reopen app", result.reopen);
  row("Unlock", result.unlock);
  for (const [name, r] of Object.entries(result.pages)) row(`Open ${name}`, r);
  row("Add entry dialog", result.openAddEntry);
  row("Save entry", result.saveEntry);
  await writeFile(`e2e/local/${label}.json`, JSON.stringify(result, null, 2) + "\n");
}
