// A long history arrives in pages, while counts and tag totals still cover all of it.
import { BASE } from "./server.mjs";
import { openBrowser } from "./browser.mjs";

export async function checkPaging() {
  const b = await openBrowser();
  const results = [];
  const text = "document.querySelector('main').innerText";
  const check = async (name, ok) => {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
    if (!ok) console.log("      got: " + (await b.js(`${text}.replace(/\\s+/g,' ').slice(0,400)`)));
  };
  const has = (value, ms = 20000) => b.until(`${text}.includes(${JSON.stringify(value)})`, ms);
  const rows = "document.querySelectorAll('main ul > li').length";
  const sizes = [];
  b.onEvent((message) => {
    if (message.method === "Network.loadingFinished") sizes.push(message.params.encodedDataLength);
  });
  try {
    await b.signUp();
    await b.until(b.heading("Overview"), 30000);
    await fetch(`${BASE}/__seed?count=3000`);
    await b.go("/transactions");
    await b.unlock();
    await check("the count covers every entry", await has("3000 entries", 40000));
    await check("one page is drawn", await b.until(`${rows} === 100`));
    await b.click("Show more", "main button");
    await check("the next page is added", await b.until(`${rows} === 200`));
    await check("progress is shown", await has("Showing 200 of 3000"));
    await b.fill("input[aria-label='Filter by tag']", "seed");
    await check("a tag filter counts all matches", await has("300 entries"));
    await check("and totals them before paging", await has("recorded expenses"));
    await check("showing one page of matches", await b.until(`${rows} === 100`));
    await b.fill("input[aria-label='Filter by tag']", "");
    await b.fill("input[aria-label='Search notes']", "Seeded entry 2999");
    await check("search reaches entries beyond the first page", await has("1 entries"));
    await check(
      `no response over 400 KB after unlock (largest ${Math.round(Math.max(...sizes.slice(-20)) / 1024)} KB)`,
      Math.max(...sizes.slice(-20)) < 400 * 1024,
    );
    await b.click("Calendar", "nav a,nav button");
    await b.until(b.heading("Calendar"));
    await check("no entries are listed before a day is picked", !(await has("Seeded entry", 3000)));
    await check("no page errors", b.errors.length === 0);
  } finally {
    await b.close();
  }
  const passed = results.filter(Boolean).length;
  console.log(`${passed}/${results.length} passed`);
  return passed === results.length;
}
