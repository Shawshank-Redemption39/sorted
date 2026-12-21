// Zepto ordering for the family's side of the app.
//
//   GET  /zepto/return?code=&state=   Zepto sends the person back here after they sign in on
//                                     Zepto's own page. The code is swapped for the home's sign-in,
//                                     which is locked and saved, and the person lands back in the app.
//   POST /zepto  {household, action}  The family's taps: connect, pick the address, build the cart,
//                                     see Zepto's list for a thing, swap, remove, see the bill, pay.
//                                     It checks the session and that the person belongs to that home.
import { finishSignIn, handleZepto, Sorry, type Member } from "../_shared/zepto.ts";
import { serverClient, zeptoDeps } from "../_shared/deps.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const deps = zeptoDeps();

  if (req.method === "GET" && url.pathname.endsWith("/return")) {
    const app = (Deno.env.get("APP_URL") ?? "").replace(/\/?$/, "/");
    // Back to the front door of the app, which opens the Zepto screen (a deep link would not load on a static host).
    const back = (result: string) => Response.redirect(`${app}?zepto=${result}`, 302);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state) return back("cancelled");
    try {
      await finishSignIn(deps, state, code);
      return back("done");
    } catch (e) {
      if (!(e instanceof Sorry)) console.error("zepto return", e);
      return back("failed");
    }
  }

  if (req.method !== "POST") return json({ ok: false, error: "bad_request" }, 405);
  const started = Date.now();
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data, error } = await serverClient().auth.getUser(token);
  if (error || !data.user) return json({ ok: false, error: "Please open Sorted again." }, 401);
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "bad_request" }, 400);
  }
  const household = typeof body.household === "string" ? body.household : "";
  if (!/^[0-9a-f-]{36}$/i.test(household)) return json({ ok: false, error: "bad_request" }, 400);
  try {
    // Who she or he is comes only from the session; the home must be one they belong to.
    const member = await deps.rpc<Member | null>("zepto_srv_member", { p_user: data.user.id, p_household: household });
    if (!member) return json({ ok: false, error: "This is not your home." }, 403);
    const checked = Date.now();
    const answer = await handleZepto(deps, household, member, body);
    // How long each tap took, in the function's logs: checking who it is, then the work (mostly Zepto).
    console.log("zepto timing", String(body.action), `check ${checked - started} ms`, `work ${Date.now() - checked} ms`);
    return json(answer);
  } catch (e) {
    console.error("zepto", e);
    return json({ ok: false, error: "Something went wrong. Try again in a minute." }, 500);
  }
});
