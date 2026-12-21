import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isConfigured = Boolean(url && key);

// The anon key is public by design: the database's privacy rules decide what anyone can see.
export const supabase = createClient(url ?? "http://localhost:54321", key ?? "not-configured", {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "sorted-session" },
});

/** The person signed in on this phone, read from the saved session without waiting on the network. */
export function savedUserId(): string | null {
  try {
    const raw = localStorage.getItem("sorted-session");
    const id = raw ? (JSON.parse(raw) as { user?: { id?: string } }).user?.id : null;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

/** Make sure this phone has a session. In the PoC every phone starts anonymous;
 *  the username and house code then tie it to a person in a home. */
let starting: Promise<string> | null = null;
export function ensureSession(): Promise<string> {
  // One sign-in at a time: two screens asking at once must not make two people.
  starting ??= (async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) return data.session.user.id;
    const { data: created, error } = await supabase.auth.signInAnonymously();
    if (error || !created.user) throw new Error(error?.message ?? "Could not start a session");
    return created.user.id;
  })().finally(() => {
    starting = null;
  });
  return starting;
}

/** Turn a database error into words a family can act on. */
export function friendlyError(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return "No internet right now. We'll try again when you're back online.";
  // A few older database messages say "her". The cook is gender neutral unless the home says otherwise.
  return msg
    .replace("Use her 10-digit mobile number", "Use the cook's 10-digit mobile number")
    .replace("Add her name", "Add the cook's name")
    .replace("Add how much you pay her first", "Add how much you pay your cook first");
}
