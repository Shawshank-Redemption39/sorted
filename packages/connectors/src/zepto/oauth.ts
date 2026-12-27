// Signing a home in to Zepto, the way Zepto's own guide describes (github.com/zeptonow/mcp):
// the person types their phone number and OTP on Zepto's page, and Zepto sends them back to
// Sorted with a one-time code. Sorted never sees the phone's OTP. OAuth 2.1 with PKCE (S256)
// and dynamic client registration.

import { McpError } from "./mcp.ts";

export const ZEPTO_MCP_URL = "https://mcp.zepto.co.in/mcp";

/** What Sorted asks Zepto to allow: reading its tools, search, addresses, the cart, checkout and orders. */
export const ZEPTO_SCOPES = [
  "tools:read",
  "tools:write",
  "dev.ucp.shopping.catalog.search:read",
  "dev.ucp.shopping.catalog.lookup:read",
  "dev.ucp.common.location.search:read",
  "dev.ucp.common.location.lookup:read",
  "dev.ucp.shopping.cart:manage",
  "dev.ucp.shopping.checkout:manage",
  "dev.ucp.shopping.order:manage",
].join(" ");

/** Zepto names the thing being signed in to by its site, not the full address of the connection. */
export const resourceOf = (mcpUrl: string) => new URL(mcpUrl).origin;

type Fetch = typeof fetch;

export interface AuthServer {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
}

export interface Tokens {
  access_token: string;
  refresh_token: string | null;
  expires_at: number | null; // ms since 1970
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function randomText(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function challengeFor(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

async function getJson(f: Fetch, url: string): Promise<any | null> {
  try {
    const r = await f(url, { headers: { accept: "application/json" } });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** Find Zepto's sign-in server from the connection's address. */
export async function discover(f: Fetch = fetch, mcpUrl = ZEPTO_MCP_URL): Promise<AuthServer> {
  const u = new URL(mcpUrl);
  const res = (await getJson(f, `${u.origin}/.well-known/oauth-protected-resource${u.pathname}`)) ?? (await getJson(f, `${u.origin}/.well-known/oauth-protected-resource`));
  const issuer: string = res?.authorization_servers?.[0] ?? u.origin;
  const base = issuer.replace(/\/$/, "");
  const meta = (await getJson(f, `${base}/.well-known/oauth-authorization-server`)) ?? (await getJson(f, `${base}/.well-known/openid-configuration`));
  if (!meta?.authorization_endpoint || !meta?.token_endpoint) throw new Error("Zepto's sign-in is not answering right now");
  return { authorization_endpoint: meta.authorization_endpoint, token_endpoint: meta.token_endpoint, registration_endpoint: meta.registration_endpoint };
}

/** Tell Zepto who is asking and where to send the person back. Returns Sorted's client id. */
export async function register(f: Fetch, server: AuthServer, redirectUri: string): Promise<string> {
  if (!server.registration_endpoint) throw new Error("Zepto's sign-in does not accept new apps right now");
  const r = await f(server.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      client_name: "Sorted",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: ZEPTO_SCOPES,
    }),
  });
  const j = (await r.json().catch(() => ({}))) as { client_id?: string; error?: string; message?: string };
  if (!r.ok || !j.client_id) {
    if (j.error === "invalid_redirect_uri") throw new Error("Zepto has not yet allowed Sorted's sign-in return address");
    throw new Error(`Zepto refused the sign-in (${j.error ?? `HTTP ${r.status}`})`);
  }
  return j.client_id;
}

export function authorizeUrl(server: AuthServer, p: { clientId: string; redirectUri: string; state: string; challenge: string; resource?: string }): string {
  const u = new URL(server.authorization_endpoint);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", p.clientId);
  u.searchParams.set("redirect_uri", p.redirectUri);
  u.searchParams.set("scope", ZEPTO_SCOPES);
  u.searchParams.set("state", p.state);
  u.searchParams.set("code_challenge", p.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("resource", p.resource ?? resourceOf(ZEPTO_MCP_URL));
  return u.toString();
}

async function token(f: Fetch, server: AuthServer, form: Record<string, string>, now: number): Promise<Tokens> {
  const r = await f(server.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form).toString(),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
  // Busy or down says nothing about the sign-in: only a plain "no" ends it.
  if (r.status >= 500 || r.status === 408 || r.status === 429 || (r.ok && !j.access_token)) throw new McpError("Zepto isn't answering right now. Try again in a minute.", r.status);
  if (!r.ok || !j.access_token) throw new SignInExpired(j.error ?? `HTTP ${r.status}`);
  return { access_token: j.access_token, refresh_token: j.refresh_token ?? null, expires_at: j.expires_in ? now + j.expires_in * 1000 : null };
}

/** Zepto no longer accepts this home's sign-in: someone has to sign in again. */
export class SignInExpired extends Error {
  constructor(why: string) {
    super(`Zepto sign-in ended (${why})`);
    this.name = "SignInExpired";
  }
}

export function exchangeCode(f: Fetch, server: AuthServer, p: { clientId: string; redirectUri: string; code: string; verifier: string; resource?: string }, now = Date.now()): Promise<Tokens> {
  return token(f, server, { grant_type: "authorization_code", client_id: p.clientId, redirect_uri: p.redirectUri, code: p.code, code_verifier: p.verifier, resource: p.resource ?? resourceOf(ZEPTO_MCP_URL) }, now);
}

export async function refresh(f: Fetch, server: AuthServer, p: { clientId: string; refreshToken: string; resource?: string }, now = Date.now()): Promise<Tokens> {
  const t = await token(f, server, { grant_type: "refresh_token", client_id: p.clientId, refresh_token: p.refreshToken, resource: p.resource ?? resourceOf(ZEPTO_MCP_URL) }, now);
  return { ...t, refresh_token: t.refresh_token ?? p.refreshToken };
}
