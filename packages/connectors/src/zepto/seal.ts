// Locks a home's Zepto sign-in before it is saved, and opens it again on the server.
// AES-256-GCM with a key that lives only in the server's secrets (ZEPTO_TOKEN_KEY), never in the
// database and never in the app. A copy of the database alone cannot open anything.

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(secret: string) {
  if (!secret || secret.length < 32) throw new Error("ZEPTO_TOKEN_KEY is missing or too short");
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** `bind` ties the locked text to one home, so one home's row can't be opened as another's. */
export async function seal(secret: string, bind: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(value));
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(bind) }, await keyFrom(secret), data);
  return `v1.${b64(iv)}.${b64(new Uint8Array(out))}`;
}

export async function unseal<T>(secret: string, bind: string, sealed: string): Promise<T> {
  const [v, iv, body] = sealed.split(".");
  if (v !== "v1" || !iv || !body) throw new Error("Unreadable sign-in");
  const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: new TextEncoder().encode(bind) }, await keyFrom(secret), unb64(body));
  return JSON.parse(new TextDecoder().decode(out)) as T;
}
