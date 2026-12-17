// Regression check: the app must keep working without a connection.
import { BASE } from "./server.mjs";
import { openBrowser, sleep } from "./browser.mjs";

export async function checkOffline() {
  const b = await openBrowser();
  const results = [];
  const check = async (name, ok) => {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
    if (ok) return;
    console.log(
      "      at: " +
        (await b.js(
          "location.pathname + ' | ' + document.body.innerText.replace(/\\s+/g,' ').slice(0,200)",
        )),
    );
  };
  // `everything` also tells the browser it has no connection, not just the server.
  const goOffline = async (everything) => {
    await fetch(`${BASE}/__down`);
    if (everything) await emulate(true);
  };
  const goOnline = async () => {
    await fetch(`${BASE}/__up`);
    await emulate(false);
  };
  const emulate = (offline) =>
    b.send("Network.emulateNetworkConditions", {
      offline,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

  try {
    await b.signUp();
    await check("online: sign up, unlock, dashboard", await b.until(b.heading("Overview"), 30000));
    await check(
      "online: offline worker takes control",
      await b.until(
        "navigator.serviceWorker.ready.then(()=>!!navigator.serviceWorker.controller)",
        45000,
      ),
    );
    await b.click("Accounts", "nav a");
    await b.until("!!document.querySelector('input[name=opening]')");
    await b.fill("input:not([name=opening])", "Test Bank");
    await b.fill("input[name=opening]", "5000");
    await b.click("Add account", "button");
    await check(
      "online: account created",
      await b.until("document.body.innerText.includes('Test Bank')"),
    );
    await b.click("Overview", "nav a");
    await b.until(b.heading("Overview"));
    await b.click("Add entry", "header button");
    await b.until("!!document.querySelector('#amount')");
    await b.fill("#amount", "125");
    await b.fill("#note", "Online tea");
    await sleep(200);
    await b.click("Save", "[role=dialog] button");
    await b.until("document.body.innerText.includes('no unsynced entries')", 30000);
    await sleep(9000); // background preload of the other pages

    await goOffline(true);
    await b.send("Page.reload");
    await check(
      "offline: reload reaches the unlock screen",
      await b.until("!!document.querySelector('#device-passphrase')"),
    );
    await b.unlock();
    await check("offline: unlock opens the dashboard", await b.until(b.heading("Overview")));
    for (const [label, title] of [
      ["Transactions", "Transactions"],
      ["Accounts", "Accounts"],
      ["Budgets", "Budgets"],
      ["Calendar", "Calendar"],
      ["Insights", "Insights"],
      ["Wealth", "Wealth"],
      ["Portfolio", "Portfolio"],
      ["Bills & EMIs", "Bills"],
      ["Settings", "Settings"],
    ]) {
      await b.click(label, "nav a");
      await check(`offline: ${label} opens`, await b.until(b.heading(title), 6000));
      const expected = { Transactions: "Online tea", Accounts: "Test Bank" }[label];
      if (expected)
        await check(
          `offline: ${label} shows saved data`,
          await b.until(`document.querySelector('main').innerText.includes('${expected}')`, 6000),
        );
    }
    await b.click("Overview", "nav a");
    await b.until(b.heading("Overview"));
    await b.click("Add entry", "header button");
    if (await b.until("!!document.querySelector('#amount')", 6000)) {
      await b.fill("#amount", "250");
      await b.fill("#note", "Offline lunch");
      await sleep(200);
      await b.click("Save", "[role=dialog] button");
      await check(
        "offline: expense saved on the device",
        await b.until(
          "!document.querySelector('#amount') && document.body.innerText.includes('Offline · saved on this device')",
        ),
      );
    } else await check("offline: add-entry form is usable", false);

    await b.go("/");
    await check(
      "offline: the home page is shown to a signed-in user",
      await b.until("document.body.innerText.includes('Open dashboard')"),
    );
    await b.go("/dashboard");
    await check(
      "offline: opening the app from its start address",
      await b.until("!!document.querySelector('#device-passphrase')"),
    );

    await goOnline();
    await b.go("/dashboard");
    await b.unlock();
    await b.until(b.heading("Overview"), 20000);
    await check(
      "back online: saved entry syncs",
      await b.until("document.body.innerText.includes('no unsynced entries')", 45000),
    );

    await goOffline(false);
    await b.send("Page.reload");
    await check(
      "connected but server unreachable: reload reaches unlock",
      await b.until("!!document.querySelector('#device-passphrase')"),
    );
    await goOnline();
  } finally {
    if (b.errors.length) console.log("page errors:", [...new Set(b.errors)].slice(0, 6));
    console.log(`${results.filter(Boolean).length}/${results.length} passed`);
    await b.close();
  }
  return results.length > 0 && results.every(Boolean);
}
