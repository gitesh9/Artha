// Attacks a local build with a throwaway database. Never point this at a live site.
import { BASE } from "./server.mjs";
import { captureSession, replay, SECRETS, signUpByApi } from "./capture.mjs";

export async function checkSecurity() {
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push(ok);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n      ${detail}`}`);
  };
  const leaks = (text) => SECRETS.filter((secret) => text.includes(secret));
  const session = await captureSession();
  const writes = session.calls.filter((c) => c.method === "POST");
  console.log(`recorded ${session.calls.length} server calls, ${writes.length} of them writes`);

  // The owner sees their own data through these calls, so the markers are meaningful.
  const own = [];
  for (const call of session.calls.filter((c) => c.method === "GET"))
    own.push(await replay(call, { cookie: session.cookie }));
  const seen = new Set(own.flatMap((r) => leaks(r.text)));
  check("control: owner reads their own data", seen.size >= 3, [...seen].join());

  const intruder = await signUpByApi();
  check("control: second account signs in", intruder.cookie.length > 20);
  const reportLeaks = async (label, cookie, mustFail) => {
    const bad = [];
    for (const call of session.calls) {
      const reply = await replay(call, { cookie });
      const name = `${call.method} ${call.url.slice(BASE.length, BASE.length + 40)}`;
      if (leaks(reply.text).length) bad.push(`${name} leaked ${leaks(reply.text)}`);
      // The signed-in-user lookup answers anyone, with nothing in it.
      else if (mustFail && reply.status < 400 && !/"?null|\$TSR|"result"/.test(reply.text))
        bad.push(`${name} answered ${reply.status}: ${reply.text.slice(0, 120)}`);
      else if (mustFail && /@example\.test|amountMinor|balanceMinor/.test(reply.text))
        bad.push(`${name} returned account data: ${reply.text.slice(0, 120)}`);
    }
    check(label, bad.length === 0, bad.slice(0, 4).join("\n      "));
  };
  await reportLeaks("signed out: no call returns account data", undefined, true);
  await reportLeaks("another account: no call returns the owner's data", intruder.cookie, false);

  const after = [];
  for (const call of session.calls.filter((c) => c.method === "GET"))
    after.push(await replay(call, { cookie: session.cookie }));
  const still = new Set(after.flatMap((r) => leaks(r.text)));
  check("owner's data survives another account replaying writes", still.size === seen.size);

  const foreign = [];
  for (const call of writes)
    foreign.push(await replay(call, { cookie: session.cookie, origin: "https://evil.example" }));
  check(
    "writes from another website are refused",
    foreign.every((r) => r.status === 403),
    foreign.map((r) => r.status).join(),
  );

  const post = (path, headers, body) =>
    fetch(BASE + path, { method: "POST", headers, body, redirect: "manual" });
  const json = { "Content-Type": "application/json", Origin: BASE };
  check("scheduled job needs its secret", (await post("/api/public/scheduled", {})).status === 401);
  check(
    "sign-in from another website is refused",
    (
      await post(
        "/api/auth/sign-in/email",
        { ...json, Origin: "https://evil.example" },
        JSON.stringify({ email: intruder.email, password: intruder.password }),
      )
    ).status === 403,
  );
  check(
    "too-short password is refused by the server",
    (
      await post(
        "/api/auth/sign-up/email",
        json,
        JSON.stringify({ name: "Weak", email: "weak@example.test", password: "seven77" }),
      )
    ).status >= 400,
  );
  const guesses = [];
  for (let i = 0; i < 20; i++)
    guesses.push(
      (
        await post(
          "/api/auth/sign-in/email",
          { ...json, "x-nf-client-connection-ip": "203.0.113.7" },
          JSON.stringify({ email: intruder.email, password: `Wrong-password-${i}!` }),
        )
      ).status,
    );
  check("repeated wrong passwords are slowed down", guesses.includes(429), guesses.join());

  const oversized = await post(
    "/api/public/sms",
    { Authorization: `Bearer ${"a".repeat(60)}` },
    "x".repeat(20000),
  );
  check("oversized message is refused", [401, 413].includes(oversized.status));

  const home = await fetch(BASE + "/");
  const header = (name) => home.headers.get(name) ?? "";
  check("pages refuse to be framed", /DENY|SAMEORIGIN/i.test(header("x-frame-options")));
  check(
    "browsers are told not to guess file types",
    header("x-content-type-options") === "nosniff",
  );
  check("other sites get no page address", header("referrer-policy") !== "");
  check("https is remembered", header("strict-transport-security") !== "");
  check(
    "session cookie is hidden from scripts and other sites",
    session.flags.length > 0 && session.flags.every((c) => c.httpOnly && c.sameSite !== "None"),
    JSON.stringify(session.flags),
  );

  const passed = results.filter(Boolean).length;
  console.log(`${passed}/${results.length} passed`);
  return passed === results.length;
}
