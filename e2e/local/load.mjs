// Many requests at once against a local build. It shows errors, payload sizes and
// server work per request, not what Netlify and Neon will do under the same load.
import { createHash, randomBytes } from "node:crypto";
import { BASE } from "./server.mjs";
import { captureSession, replay } from "./capture.mjs";

const CONCURRENCY = 20;
const REQUESTS = 100;
const ENTRIES = 3000;

async function hammer(total, concurrency, task) {
  const times = [];
  const statuses = new Map();
  let bytes = 0;
  let next = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < total) {
        const n = next++;
        const t = performance.now();
        const reply = await task(n).catch(() => ({ status: 0, text: "" }));
        times.push(performance.now() - t);
        statuses.set(reply.status, (statuses.get(reply.status) ?? 0) + 1);
        bytes = Math.max(bytes, Buffer.byteLength(reply.text));
      }
    }),
  );
  times.sort((a, b) => a - b);
  const at = (q) => Math.round(times[Math.floor((times.length - 1) * q)]);
  return {
    p50: at(0.5),
    p95: at(0.95),
    perSecond: Math.round((total / (performance.now() - started)) * 1000),
    kb: Math.round(bytes / 1024),
    statuses: Object.fromEntries(statuses),
  };
}

export async function checkLoad() {
  const session = await captureSession();
  await fetch(`${BASE}/__seed?count=${ENTRIES}`);
  const db = await globalThis.__arthaTestDb;
  const results = [];
  const check = (name, ok) => {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  };
  const report = (name, r) =>
    console.log(
      `${name.padEnd(28)} p50 ${String(r.p50).padStart(5)}ms  p95 ${String(r.p95).padStart(5)}ms  ${String(r.perSecond).padStart(4)}/s  ${String(r.kb).padStart(5)}KB  ${JSON.stringify(r.statuses)}`,
    );

  const get = async (url, headers) => {
    const response = await fetch(url, { headers });
    return { status: response.status, text: await response.text() };
  };
  const landing = await hammer(300, CONCURRENCY, () => get(`${BASE}/`));
  report("landing page", landing);
  check("landing page: every request succeeds", landing.statuses[200] === 300);

  // One line per server function, keeping the heaviest recorded variation of each.
  const byPath = new Map();
  for (const call of session.calls.filter((c) => c.method === "GET"))
    byPath.set(call.url.split("?")[0], call);
  let failures = 0;
  const heavy = [];
  for (const call of byPath.values()) {
    const sample = await replay(call, { cookie: session.cookie });
    const r = await hammer(REQUESTS, CONCURRENCY, () => replay(call, { cookie: session.cookie }));
    failures += REQUESTS - (r.statuses[200] ?? 0);
    heavy.push({ ...r, id: nameOf(call, sample.text) });
  }
  for (const r of heavy.sort((a, b) => b.p95 - a.p95)) report(r.id, r);
  check(`signed-in reads with ${ENTRIES} entries: no failures`, failures === 0);

  const [{ id: userId }] = (await db.$client.query(`select id from "user" limit 1`)).rows;
  const key = `${Buffer.from(userId).toString("base64url")}.${randomBytes(32).toString("base64url")}`;
  await db.$client.query(
    `insert into finance_record (id, user_id, kind, payload) values ($1, $2, 'sms-key', $3)
     on conflict (id) do update set payload = excluded.payload`,
    [`sms-key:${userId}`, userId, { hash: createHash("sha256").update(key).digest("hex") }],
  );
  const send = async (authorization, body) => {
    const response = await fetch(`${BASE}/api/public/sms`, {
      method: "POST",
      headers: { "Content-Type": "text/plain", Authorization: `Bearer ${authorization}` },
      body,
    });
    return { status: response.status, text: await response.text() };
  };
  const guesses = await hammer(300, CONCURRENCY, (n) => send(`${"x".repeat(40)}${n}`, "hi"));
  report("messages, wrong key", guesses);
  check("wrong keys are all refused under load", guesses.statuses[401] === 300);
  const flood = await hammer(400, CONCURRENCY, (n) =>
    send(key, `Rs ${n + 1} debited from A/c XX1234 to SHOP`),
  );
  report("messages, flood of 400", flood);
  const [{ n }] = (
    await db.$client.query(
      `select count(*)::int as n from finance_record where kind = 'sms-message'`,
    )
  ).rows;
  console.log(`messages kept: ${n}`);
  check("a flood cannot fill the review list without limit", n >= 300 && n <= 300 + CONCURRENCY);
  check("flood is answered without server errors", !flood.statuses[500] && !flood.statuses[0]);

  const passed = results.filter(Boolean).length;
  console.log(`${passed}/${results.length} passed`);
  return passed === results.length;
}

/** Server function ids are encoded in the address; decode them for a readable table. */
function nameOf(call) {
  const id = call.url.split("/_serverFn/")[1].split("?")[0];
  try {
    const { file, export: name } = JSON.parse(Buffer.from(id, "base64url").toString());
    return (name ?? file).replace(/_createServerFn_handler$/, "").slice(0, 28);
  } catch {
    return id.slice(0, 12);
  }
}
