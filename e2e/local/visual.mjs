// Screenshots every page (desktop dark and light, phone) and compares them with the
// saved set. `--update` accepts the current look. Also checks sideways overflow.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BASE } from "./server.mjs";
import { openBrowser, sleep } from "./browser.mjs";

const NOW = Date.parse("2026-12-14T06:00:00Z");
const PAGES = [
  ["Overview", "dashboard"],
  ["Insights", "insights"],
  ["Import", "import"],
  ["Bank messages", "messages"],
  ["Transactions", "transactions"],
  ["Calendar", "calendar"],
  ["Budgets", "budgets"],
  ["Accounts", "accounts"],
  ["Wealth", "wealth"],
  ["Portfolio", "portfolio"],
  ["Goals", "goals"],
  ["Bills & EMIs", "bills"],
  ["Split expenses", "splits"],
  ["Shared expenses", "groups"],
  ["Planning lab", "planner"],
  ["Tax scenarios", "tax"],
  ["Assistant", "assistant"],
  ["Encrypted backup", "backup"],
  ["Sync history", "sync-history"],
  ["Settings", "settings"],
];
const BASELINE = "e2e/local/visual-baseline";
const OUTPUT = "e2e/local/visual-output";
/** Share of pixels that may differ (text antialiasing) before a page counts as changed. */
const TOLERANCE = 0.0005;

/** The same clock in the server and the browser, so dates do not change between runs. */
const clock = (offset) => `(() => {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...args) { super(...(args.length ? args : [Real.now() + ${offset}])); }
    static now() { return Real.now() + ${offset}; }
  };
})()`;

export async function checkVisual(flags) {
  const update = flags.includes("--update");
  const offset = NOW - Date.now();
  (0, eval)(clock(offset));
  // Live exchange rates would change the figures from one day to the next.
  const live = globalThis.fetch;
  globalThis.fetch = (input, init) =>
    String(input).includes("api.frankfurter.app")
      ? Promise.resolve(
          Response.json({
            base: "INR",
            date: "2026-12-11",
            rates: {
              USD: 0.011,
              EUR: 0.01,
              GBP: 0.0085,
              SGD: 0.014,
              JPY: 1.7,
              AUD: 0.017,
              CAD: 0.015,
            },
          }),
        )
      : live(input, init);
  await mkdir(BASELINE, { recursive: true });
  await mkdir(OUTPUT, { recursive: true });

  const b = await openBrowser();
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: clock(offset) });
  const problems = [];
  let compared = 0;
  let created = 0;

  const size = (width, height, mobile) =>
    b.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      mobile,
      deviceScaleFactor: 1,
    });
  const theme = (name) =>
    b.js(`(()=>{const root=document.documentElement;
      root.dataset.theme=${JSON.stringify(name)};
      root.classList.toggle('dark', ${name === "dark"});})()`);
  // Things that differ between runs without the design changing.
  const steady = () =>
    b.js(`(()=>{
      if (!document.getElementById('steady')) {
        const style = document.createElement('style'); style.id = 'steady';
        style.textContent = '*{animation:none!important;transition:none!important;caret-color:transparent!important}';
        document.head.append(style);
      }
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode()); ) {
        const next = node.textContent.replace(/check-\\d+@example\\.test/g, 'check@example.test');
        if (next !== node.textContent) node.textContent = next;
      }
      for (const id of document.querySelectorAll('main .select-all')) id.textContent = 'access-id';
      document.activeElement?.blur();
      scrollTo(0, 0);
    })()`);
  const difference = (a, c) =>
    b.js(`(async()=>{
      const load = (data) => new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.src = 'data:image/png;base64,' + data; });
      const [x, y] = await Promise.all([load(${JSON.stringify(a)}), load(${JSON.stringify(c)})]);
      if (x.width !== y.width || x.height !== y.height) return 1;
      const pixels = (image) => { const canvas = new OffscreenCanvas(image.width, image.height); const g = canvas.getContext('2d'); g.drawImage(image, 0, 0); return g.getImageData(0, 0, image.width, image.height).data; };
      const p = pixels(x), q = pixels(y); let changed = 0;
      for (let i = 0; i < p.length; i += 4)
        if (Math.abs(p[i]-q[i]) + Math.abs(p[i+1]-q[i+1]) + Math.abs(p[i+2]-q[i+2]) > 40) changed++;
      return changed / (p.length / 4);
    })()`);
  // A refresh can begin a moment after a page appears, so it must stay quiet for a while.
  const settled = async () => {
    for (let quiet = 0, tries = 0; tries < 80; tries++) {
      quiet = (await b.js("document.body.innerText.includes('Updating data')")) ? 0 : quiet + 1;
      if (quiet === 5) return true;
      await sleep(250);
    }
    return false;
  };
  const shoot = async (name) => {
    if (!(await settled())) problems.push(`${name} never finished updating`);
    await b.js("document.fonts.ready.then(() => true)");
    await steady();
    await sleep(250);
    const shot = (await b.send("Page.captureScreenshot", { format: "png" })).result.data;
    const file = join(BASELINE, `${name}.png`);
    if (update || !existsSync(file)) {
      await writeFile(file, Buffer.from(shot, "base64"));
      created++;
      return;
    }
    compared++;
    const share = await difference((await readFile(file)).toString("base64"), shot);
    if (share <= TOLERANCE) return;
    await writeFile(join(OUTPUT, `${name}.png`), Buffer.from(shot, "base64"));
    problems.push(`${name} looks different (${(share * 100).toFixed(2)}% of pixels)`);
  };
  const overflow = async (name) => {
    const wide = await b.js(
      "document.documentElement.scrollWidth - document.documentElement.clientWidth",
    );
    if (wide > 1) problems.push(`${name} scrolls sideways by ${wide}px`);
  };

  try {
    await size(1280, 900, false);
    await b.signUp();
    await b.until(b.heading("Overview"), 30000);
    await fetch(`${BASE}/__seed?count=60`);
    // Saved figures count as fresh for 30 seconds; after that a reload fetches the seeded entries.
    await sleep(31000);
    await b.go("/dashboard");
    await b.unlock();
    await b.until(b.heading("Overview"), 30000);
    if (!(await b.until("document.querySelector('main').innerText.includes('80,000')", 20000)))
      problems.push("dashboard does not show the seeded income");
    for (const [label, name] of PAGES) {
      await size(1280, 900, false);
      await b.click(label, "nav a,nav button");
      const opened = await b.until(
        `location.pathname === '/${name}' && !!document.querySelector('main h1') && !document.querySelector('main [role=status]')?.textContent.includes('Loading')`,
        20000,
      );
      if (!opened) problems.push(`${name} did not open`);
      await sleep(1200);
      for (const mode of ["dark", "light"]) {
        await theme(mode);
        await shoot(`${name}-desktop-${mode}`);
      }
      await theme("dark");
      for (const width of [390, 320]) {
        await size(width, 844, true);
        await sleep(600);
        await overflow(`${name} at ${width}px`);
        if (width === 390) await shoot(`${name}-phone`);
      }
    }
    if (b.errors.length) problems.push(`page errors: ${b.errors.join(" | ")}`);
  } finally {
    await b.close();
  }
  for (const problem of problems) console.log(`FAIL  ${problem}`);
  console.log(
    `${created} screenshots saved, ${compared} compared, ${problems.length} problem(s) across ${PAGES.length} pages`,
  );
  return problems.length === 0;
}
