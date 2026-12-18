// The cook's taps in the app (Shuru, Ban gaya, what's missing, chhutti, Haan for a new home).
// The app calls this with her session; it works out which cook she is and runs the same
// rules and database functions as the WhatsApp bot. See ../_shared/cookApp.ts.
import { handleCookTap } from "../_shared/cookApp.ts";
import { botDeps, serverClient } from "../_shared/deps.ts";

declare const Deno: { serve(h: (r: Request) => Response | Promise<Response>): void };

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "bad_request" }, 405);
  // Who is asking: her session, checked with Supabase. Nothing else in the request says who she is.
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data, error } = await serverClient().auth.getUser(token);
  if (error || !data.user) return json({ ok: false, error: "not_cook" }, 401);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "bad_request" });
  }
  try {
    return json(await handleCookTap(botDeps(), data.user.id, body));
  } catch (e) {
    console.error("cook-app", e);
    return json({ ok: false, error: "server" }, 500);
  }
});
