// A small local backend for trying the web app without a Supabase account.
// It gives the app the same two things Supabase does:
//   /rest/v1  -> PostgREST on a fresh local database with every migration and the starter catalog
//   /auth/v1  -> anonymous sign-in only (the PoC needs nothing else)
//   /functions/v1/cook-app -> the cook's taps, run by the same code as the real server function
//   /functions/v1/zepto    -> Zepto ordering, same server code, against a stand-in Zepto (no real orders).
//                             Its sign-in page signs in at once; "pay" an order with: curl -X POST localhost:54321/fake-zepto/paid
//                             ZEPTO_PASTE=1 signs in the way the live app does: copy the address, paste it back.
//                             ZEPTO_FREE_FROM=199 makes delivery free from ₹199, as in some of Zepto's areas (else it always costs ₹30).
//                             ZEPTO_LICIOUS=1 is a home that has bought Licious chicken, with more kinds and brands of it on the shelf.
// Usage: POSTGREST_BIN=/path/to/postgrest pnpm dev:stack   (needs `pnpm db:local` first)
// Then run the web app with VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=<printed key>.
import { createServer, request } from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { freshDatabase, rpcAdapter } from "../tests/db/helpers.ts";
import { handleCookTap } from "../supabase/functions/_shared/cookApp.ts";
import { finishSignIn, handleZepto, zeptoSweep, type Member, type ZeptoDeps } from "../supabase/functions/_shared/zepto.ts";
import { FakeZepto, MORE_CHICKEN } from "../tests/db/fake-zepto.ts";

const SECRET = "sorted-local-dev-secret-at-least-32-characters";
const PORT = 54321;
const REST_PORT = 54322;
const DB = "sorted_dev";
const PG_PORT = Number(process.env.SORTED_PG_PORT ?? 54329);

const b64 = (o: object | Buffer) => Buffer.from(o instanceof Buffer ? o : JSON.stringify(o)).toString("base64url");
function jwt(claims: object): string {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64(claims);
  return `${head}.${body}.${createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
function verify(token: string): Record<string, unknown> | null {
  const [h, b, s] = token.split(".");
  if (!h || !b || !s || createHmac("sha256", SECRET).update(`${h}.${b}`).digest("base64url") !== s) return null;
  return JSON.parse(Buffer.from(b, "base64url").toString());
}

const ANON_KEY = jwt({ role: "anon", iss: "sorted-dev", iat: 1765700000, exp: 2081000000 });
const refreshTokens = new Map<string, string>(); // refresh token -> user id
// How long a sign-in lasts. The journey video moves the clock days ahead, so it asks for longer.
// (Sign-ins carry no "issued at" time: under a moved clock it would be in PostgREST's future.)
const TOKEN_SECONDS = Number(process.env.SORTED_TOKEN_HOURS ?? 1) * 3600;

function session(uid: string) {
  const now = Math.floor(Date.now() / 1000);
  const refresh = randomUUID();
  refreshTokens.set(refresh, uid);
  const user = { id: uid, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  return {
    access_token: jwt({ sub: uid, role: "authenticated", aud: "authenticated", is_anonymous: true, exp: now + TOKEN_SECONDS }),
    token_type: "bearer",
    expires_in: TOKEN_SECONDS,
    expires_at: now + TOKEN_SECONDS,
    refresh_token: refresh,
    user,
  };
}

async function main() {
  const db = await freshDatabase(DB);
  await db.query(`do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'authenticator') then
      create role authenticator login noinherit;
    end if; end $$;
    grant anon, authenticated, service_role to authenticator;`);
  await db.end();
  console.log("Fresh database ready:", DB);

  const conf = join(tmpdir(), "sorted-postgrest.conf");
  writeFileSync(
    conf,
    [
      `db-uri = "postgres://authenticator@localhost:${PG_PORT}/${DB}"`,
      `db-schemas = "public"`,
      `db-anon-role = "anon"`,
      `jwt-secret = "${SECRET}"`,
      `server-port = ${REST_PORT}`,
      `db-channel-enabled = false`,
    ].join("\n"),
  );
  const rest = spawn(process.env.POSTGREST_BIN ?? "postgrest", [conf], { stdio: ["ignore", "inherit", "inherit"] });
  process.on("exit", () => rest.kill());
  process.on("SIGINT", () => process.exit(0));
  process.on("SIGTERM", () => process.exit(0));

  // The cook-app function's own database connection (the server role). One tap at a time.
  const server = new pg.Client({ host: "localhost", port: PG_PORT, user: "postgres", database: DB });
  await server.connect();
  const items = (await server.query("select id, name, names from public.items")).rows;
  const serverDeps = { rpc: rpcAdapter(server), items: async () => items };
  let line: Promise<unknown> = Promise.resolve();

  // Zepto, against the stand-in. It "returns" to this server, like the hosted sign-in will.
  const APP = process.env.APP_URL ?? "http://localhost:5173/";
  const fake = new FakeZepto();
  if (process.env.ZEPTO_FREE_FROM) fake.freeFrom = Number(process.env.ZEPTO_FREE_FROM) * 100;
  if (process.env.ZEPTO_SMALL_CART) (fake.smallCart = true), (fake.deliveryFee = 3500); // a small cart pays three fees, as on a real bill
  if (process.env.ZEPTO_LICIOUS) (fake.shelf = [...MORE_CHICKEN, ...fake.shelf]), (fake.past = ["v-chicken-boneless", "v-paneer-mm", "v-milk", "v-egg-6"]); // a home that has bought Licious chicken
  for (const id of (process.env.ZEPTO_REFUSE ?? "").split(",").filter(Boolean)) fake.refuse.add(id); // on the shelf, but sold out when it is added
  fake.allowed.push(/^http:\/\/localhost:54321\//);
  const zeptoDeps: ZeptoDeps = {
    rpc: rpcAdapter(server), fetch: fake.fetch, tokenKey: SECRET, redirectUri: process.env.ZEPTO_PASTE ? "http://localhost/callback" : `http://localhost:${PORT}/functions/v1/zepto/return`,
    mcpUrl: "https://mcp.zepto.test/mcp", log: (...a) => console.error(...a),
  };
  setInterval(() => void (line = line.then(() => zeptoSweep(zeptoDeps)).catch((e) => console.error("zepto sweep", e))), 60_000);

  createServer(async (req, res) => {
    const cors = {
      "access-control-allow-origin": req.headers.origin ?? "*",
      "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
      "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range, x-total-count",
    };
    if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
    const url = new URL(req.url ?? "/", "http://x");
    const send = (status: number, body: unknown) => res.writeHead(status, { ...cors, "content-type": "application/json" }).end(JSON.stringify(body));

    if (url.pathname.startsWith("/auth/v1")) {
      const path = url.pathname.slice("/auth/v1".length);
      let raw = "";
      for await (const c of req) raw += c;
      const body = raw ? JSON.parse(raw) : {};
      if (path === "/signup" && req.method === "POST") return send(200, session(randomUUID()));
      if (path === "/token" && url.searchParams.get("grant_type") === "refresh_token") {
        const uid = refreshTokens.get(body.refresh_token);
        return uid ? send(200, session(uid)) : send(400, { error: "invalid_grant", error_description: "Invalid Refresh Token" });
      }
      if (path === "/user") {
        const claims = verify(String(req.headers.authorization ?? "").replace(/^Bearer /i, ""));
        return claims?.sub ? send(200, { id: claims.sub, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {} }) : send(401, { msg: "Invalid token" });
      }
      if (path === "/logout") return res.writeHead(204, cors).end();
      return send(404, { msg: `Not in the local stand-in: ${path}` });
    }

    if (url.pathname === "/functions/v1/cook-app" && req.method === "POST") {
      const claims = verify(String(req.headers.authorization ?? "").replace(/^Bearer /i, ""));
      if (!claims?.sub) return send(401, { ok: false, error: "not_cook" });
      let raw = "";
      for await (const c of req) raw += c;
      const work = line.then(() => handleCookTap(serverDeps, String(claims.sub), JSON.parse(raw || "null")));
      line = work.catch(() => {});
      try {
        return send(200, await work);
      } catch (e) {
        console.error("cook-app", e);
        return send(500, { ok: false, error: "server" });
      }
    }

    if (url.pathname === "/functions/v1/zepto/return") {
      const ok = await finishSignIn(zeptoDeps, url.searchParams.get("state") ?? "", url.searchParams.get("code") ?? "").then(() => "done", () => "failed");
      return res.writeHead(302, { ...cors, location: `${APP}?zepto=${ok}` }).end();
    }
    // The stand-in for Zepto's own sign-in page: it signs the person in at once and sends them back.
    if (url.pathname === "/fake-zepto/authorize") return res.writeHead(302, { ...cors, location: fake.signIn(`https://auth.zepto.test/authorize${url.search}`) }).end();
    // The stand-in for paying in a UPI app.
    if (url.pathname === "/fake-zepto/paid") {
      for (const o of fake.orders) o.status = "SUCCESS";
      return send(200, { paid: fake.orders.length });
    }
    if (url.pathname === "/functions/v1/zepto" && req.method === "POST") {
      const claims = verify(String(req.headers.authorization ?? "").replace(/^Bearer /i, ""));
      if (!claims?.sub) return send(401, { ok: false, error: "Please open Sorted again." });
      let raw = "";
      for await (const c of req) raw += c;
      const body = JSON.parse(raw || "{}");
      const work = line.then(async () => {
        const member = await zeptoDeps.rpc<Member | null>("zepto_srv_member", { p_user: String(claims.sub), p_household: body.household });
        if (!member) return { ok: false, error: "This is not your home." };
        const r = await handleZepto(zeptoDeps, body.household, member, body);
        // Send the browser to the stand-in sign-in page instead of Zepto's.
        if (body.action === "start" && typeof r.url === "string") r.url = r.url.replace("https://auth.zepto.test/authorize", `http://localhost:${PORT}/fake-zepto/authorize`);
        return r;
      });
      line = work.catch(() => {});
      try {
        return send(200, await work);
      } catch (e) {
        console.error("zepto", e);
        return send(500, { ok: false, error: "server" });
      }
    }

    if (url.pathname.startsWith("/rest/v1")) {
      const headers: Record<string, string | string[] | undefined> = { ...req.headers, host: `localhost:${REST_PORT}` };
      delete headers.apikey;
      const p = request({ host: "localhost", port: REST_PORT, method: req.method, path: url.pathname.slice("/rest/v1".length) + url.search, headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, { ...r.headers, ...cors });
        r.pipe(res);
      });
      p.on("error", (e) => send(502, { message: String(e) }));
      return req.pipe(p);
    }
    send(404, { msg: "Not found" });
  }).listen(PORT, () => {
    console.log(`Local backend on http://localhost:${PORT}`);
    console.log(`VITE_SUPABASE_URL=http://localhost:${PORT}`);
    console.log(`VITE_SUPABASE_ANON_KEY=${ANON_KEY}`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
