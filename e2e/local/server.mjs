// Serves a local test build: static files plus the built server handler.
// Control routes under /__ exist only here, never in the deployed app.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, extname } from "node:path";
import { pathToFileURL } from "node:url";

export const PORT = 4173;
export const BASE = `http://localhost:${PORT}`;

export async function startServer() {
  const root = process.cwd();
  const pub = join(root, "dist/client");
  // Set before the handler loads so no real credential from .env can be used.
  Object.assign(process.env, {
    DATABASE_URL: "",
    BETTER_AUTH_SECRET: "local-test-only-secret-0123456789abcdef",
    BETTER_AUTH_URL: BASE,
    RESEND_API_KEY: "",
    OPENROUTER_API_KEY: "",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
  });
  const handler = (await import(pathToFileURL(join(root, "dist/server/server.js")).href)).default;
  const types = {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".html": "text/html; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webmanifest": "application/manifest+json",
    ".gz": "application/gzip",
    ".wasm": "application/wasm",
  };
  let down = false;
  let latency = 0;

  /** Add one account and `count` entries spread over two years for every user. */
  async function seed(count) {
    const db = await globalThis.__arthaTestDb;
    await db.$client.exec(`
      insert into money_account (id, user_id, name, type, currency, opening_balance_minor)
        select 'seed-' || id, id, 'Seed Bank', 'bank', 'INR', 10000000 from "user"
        on conflict do nothing;
      insert into "transaction" (id, user_id, account_id, kind, amount_minor, currency, category, note, occurred_on)
        select u.id || '-' || n, u.id, 'seed-' || u.id,
          case when n % 30 = 0 then 'income' else 'expense' end,
          case when n % 30 = 0 then 8000000 else 5000 + (n * 7919) % 200000 end,
          'INR',
          (array['Food','Transport','Shopping','Bills','Health','Other'])[1 + n % 6],
          'Seeded entry ' || n || case when n % 10 = 0 then ' #seed' else '' end,
          current_date - (n % 730)
        from "user" u, generate_series(1, ${Number(count)}) n
        on conflict do nothing;
    `);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, BASE);
      if (url.pathname.startsWith("/__")) {
        if (url.pathname === "/__down") down = true;
        if (url.pathname === "/__up") down = false;
        if (url.pathname === "/__latency") latency = Number(url.searchParams.get("ms"));
        if (url.pathname === "/__seed") await seed(url.searchParams.get("count"));
        res.writeHead(204);
        return res.end();
      }
      if (down) return req.socket.destroy();
      if (latency) await new Promise((resolve) => setTimeout(resolve, latency));
      const file = join(pub, decodeURIComponent(url.pathname));
      if (req.method === "GET" && file.startsWith(pub)) {
        if ((await stat(file).catch(() => null))?.isFile()) {
          res.writeHead(200, {
            "content-type": types[extname(file)] ?? "application/octet-stream",
            "cache-control": "no-cache",
          });
          return res.end(await readFile(file));
        }
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) headers.set(key, String(value));
      // Netlify adds the caller's address; do the same so per-address limits apply.
      if (!headers.has("x-nf-client-connection-ip"))
        headers.set("x-nf-client-connection-ip", req.socket.remoteAddress ?? "127.0.0.1");
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const response = await handler.fetch(
        new Request(url, { method: req.method, headers, body }),
        {},
        {},
      );
      const out = Object.fromEntries(response.headers);
      const cookies = response.headers.getSetCookie();
      if (cookies.length) out["set-cookie"] = cookies;
      res.writeHead(response.status, out);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(error);
      res.writeHead(500);
      res.end("error");
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(PORT, resolve));
  return () => {
    server.closeAllConnections();
    server.close();
  };
}
