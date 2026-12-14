// Upload made-up statements in a real browser and check what lands in the review table.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBrowser, sleep } from "./browser.mjs";
import { EXPECTED, writeCsv, writeLockedPdf, writePrintedPdf } from "./statements.mjs";

const PASSWORD = "cust1234";

export async function checkImports() {
  const folder = await mkdtemp(join(tmpdir(), "artha-statements-"));
  const csv = join(folder, "statement.csv");
  const printed = join(folder, "statement.pdf");
  const locked = join(folder, "locked.pdf");
  const b = await openBrowser();
  const results = [];
  const check = async (name, ok, detail) => {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
    if (ok) return;
    console.log(
      "      got: " +
        (detail ??
          (await b.js(
            "document.querySelector('main')?.innerText.replace(/\\s+/g,' ').slice(0,500)",
          ))),
    );
  };
  const rows = () =>
    b.js(`[...document.querySelectorAll('tbody tr')].map(tr=>[
      tr.querySelector('input[type=date]').value, tr.querySelector('input[type=number]').value,
      tr.querySelector('select').value, tr.querySelector('input[maxlength="200"]').value])`);
  const upload = async (path) => {
    const root = await b.send("DOM.getDocument");
    const input = await b.send("DOM.querySelector", {
      nodeId: root.result.root.nodeId,
      selector: "input[accept*='.csv']",
    });
    await b.send("DOM.setFileInputFiles", { files: [path], nodeId: input.result.nodeId });
    await sleep(500);
  };
  const reads = async (name, path) => {
    await upload(path);
    await b.until("document.querySelectorAll('tbody tr').length >= 5", 20000);
    const got = await rows();
    await check(name, JSON.stringify(got) === JSON.stringify(EXPECTED), JSON.stringify(got));
  };
  const openImport = async () => {
    await b.click("Overview", "nav a");
    await b.until(b.heading("Overview"));
    await b.click("Import", "nav a");
    await b.until("!!document.querySelector(\"input[accept*='.csv']\")");
    await sleep(400);
  };

  try {
    await writeCsv(csv);
    await writeLockedPdf(locked, PASSWORD);
    await writePrintedPdf(b, printed);
    await b.signUp();
    await b.until(b.heading("Overview"), 30000);
    await b.click("Accounts", "nav a");
    await b.until("!!document.querySelector('input[name=opening]')");
    await b.fill("input:not([name=opening])", "Test Bank");
    await b.fill("input[name=opening]", "10000");
    await b.click("Add account", "button");
    await b.until("document.body.innerText.includes('Test Bank')");

    await openImport();
    await reads("CSV with bank preamble and summary line", csv);
    await openImport();
    await reads("PDF table", printed);

    await openImport();
    await upload(locked);
    await check(
      "locked PDF asks for its password",
      await b.until("!!document.querySelector('input[type=password]')"),
    );
    await b.fill("input[type=password]", "wrong");
    await b.click("Open PDF", "button");
    await check(
      "wrong password is refused",
      await b.until("document.body.innerText.includes('did not open')"),
    );
    await b.fill("input[type=password]", PASSWORD);
    await sleep(200);
    await b.click("Open PDF", "button");
    await b.until("document.querySelectorAll('tbody tr').length >= 5", 20000);
    const got = await rows();
    await check(
      "locked PDF reads after unlocking",
      JSON.stringify(got) === JSON.stringify(EXPECTED),
      JSON.stringify(got),
    );

    await b.click("Confirm 5 selected entries", "button");
    await check(
      "confirm queues all rows",
      await b.until("document.body.innerText.includes('5 entries saved')"),
    );
    await check(
      "all rows sync",
      await b.until("document.body.innerText.includes('no unsynced entries')", 45000),
    );

    await b.go("/import");
    await b.unlock();
    await b.until("!!document.querySelector(\"input[accept*='.csv']\")", 20000);
    await sleep(1500);
    await upload(csv);
    await b.until("document.querySelectorAll('tbody tr').length >= 5", 20000);
    await check(
      "uploading the same statement again marks every row as a duplicate",
      await b.until(
        "[...document.querySelectorAll('tbody tr')].length === 5 && [...document.querySelectorAll('tbody input[type=checkbox]')].every(x=>!x.checked)",
        5000,
      ),
      await b.js(
        "JSON.stringify([...document.querySelectorAll('tbody tr')].map(tr=>[tr.querySelector('input[type=checkbox]').checked, tr.lastElementChild.innerText]))",
      ),
    );
    await check("no page errors", b.errors.length === 0, b.errors.join(" | "));
  } finally {
    await b.close();
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
  const passed = results.filter(Boolean).length;
  console.log(`${passed}/${results.length} passed`);
  return passed === results.length;
}
