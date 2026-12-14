// Drives an installed Chrome or Edge over the DevTools protocol; nothing extra to download.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { BASE } from "./server.mjs";

const DEBUG_PORT = 9333;
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  const found = [
    process.env.BROWSER_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((path) => path && existsSync(path));
  if (!found) throw new Error("No Chrome or Edge found. Set BROWSER_PATH.");
  return found;
}

export async function openBrowser() {
  const profile = await mkdtemp(join(tmpdir(), "artha-cdp-"));
  const child = spawn(findBrowser(), [
    "--headless=new",
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--window-size=1280,900",
    "about:blank",
  ]);
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(200);
    target = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
      .then((response) => response.json())
      .then((list) => list.find((item) => item.type === "page"))
      .catch(() => undefined);
  }
  if (!target) throw new Error("The browser did not start.");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  let id = 0;
  const waiting = new Map();
  const listeners = new Set();
  const errors = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
      return;
    }
    if (message.method === "Runtime.exceptionThrown")
      errors.push(message.params.exceptionDetails.exception?.description?.slice(0, 200));
    for (const listener of listeners) listener(message);
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const request = ++id;
      waiting.set(request, resolve);
      socket.send(JSON.stringify({ id: request, method, params }));
    });
  const js = async (expression) =>
    (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result
      ?.result?.value;
  const until = async (expression, ms = 15000, every = 100) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await js(expression)) return true;
      await sleep(every);
    }
    return false;
  };
  const fill = (selector, value) =>
    js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  const click = (text, selector = "button,a") =>
    js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!e)return false;e.click();return true})()`);
  const go = async (path) => {
    await send("Page.navigate", { url: BASE + path });
    await sleep(500);
  };
  const heading = (text) =>
    `document.querySelector('main h1')?.textContent.includes(${JSON.stringify(text)})`;

  const passphrase = `${randomUUID()} local`;
  /** Sets up the device vault the first time, unlocks it afterwards. */
  const unlock = async () => {
    await until("!!document.querySelector('#device-passphrase')");
    await sleep(400);
    await fill("#device-passphrase", passphrase);
    await fill("#device-confirmation", passphrase);
    await js("document.querySelector('form button:not([type=button])').click()");
  };
  /** A new account with random credentials in the throwaway database. */
  const signUp = async () => {
    await go("/auth");
    await until("!!document.querySelector('#email')");
    // A click before the page is interactive does nothing, so try until the form switches.
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      await click("New here? Create an account");
      if (await until("!!document.querySelector('#name')", 1000)) break;
    }
    await fill("#name", "Local Check");
    await fill("#email", `check-${Date.now()}@example.test`);
    await fill("#password", `Aa1!${randomUUID()}`);
    await click("Create account", "button");
    await unlock();
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");

  return {
    send,
    js,
    until,
    fill,
    click,
    go,
    heading,
    unlock,
    signUp,
    errors,
    onEvent: (listener) => listeners.add(listener),
    async close() {
      socket.close();
      child.kill();
      await sleep(800);
      await rm(profile, { recursive: true, force: true }).catch(() => {});
    },
  };
}
