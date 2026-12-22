// "Which home is this message about?"
// Checked in this order: a home named in the message, the conversation already
// open, her time slot, or she has only one home. If none settles it, we ask
// with a numbered list. We never guess between two homes.

export interface CookHome {
  link_id: string;
  household_id: string;
  name: string; // "Mehta ghar"
  slot_start: string | null; // "10:00"
  slot_end: string | null; // "11:30"
}

export interface WhichHomeFacts {
  message: string;
  homes: CookHome[]; // her active links only
  openConversationLinkId: string | null; // a read-back or question still waiting for her answer
  now: string; // local time "HH:MM" in India
}

export type WhichHomeDecision =
  | { kind: "home"; link_id: string; because: "named" | "open_conversation" | "time_slot" | "only_home" }
  // same_name: her message named several homes equally well ("Test 3397" and "test-3397"); options are only those.
  | { kind: "ask"; because: "same_name" | "unknown"; options: { number: number; link_id: string; name: string }[] }
  // She wrote a home's name with more to it than any of hers: "Test-3397" when only "Test home" is linked to her.
  | { kind: "unknown_name"; said: string }
  | { kind: "no_homes" };

/** Words that usually trail a home's name and can be left out when she says it. */
const HOME_WORDS = ["ghar", "home", "house", "family", "ke", "ka", "ki", "wale", "waale", "घर", "के", "का", "की", "वाले"];

function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[\s,.:;!?'"()-]+/)
    .filter((t) => t.length >= 3 && !HOME_WORDS.includes(t));
}

const plain = (s: string) => s.toLowerCase().normalize("NFC").replace(/\s+/g, " ").trim();

/** Only the letters and numbers: "Test-3397", "Test – 3397" and "test3397" are all "test3397" (phones turn a dash into a long one). */
const lettersOnly = (s: string) => plain(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const withoutGhar = (name: string) => plain(name).replace(/ (ghar|home|house|family)$/, "");

/** Her whole message is this home's name, whatever the spaces and dashes. */
function isSameName(message: string, name: string): boolean {
  const said = lettersOnly(message);
  return said.length >= 3 && (said === lettersOnly(name) || said === lettersOnly(withoutGhar(name)));
}

/** Her whole message is this home's name, letter for letter, with or without "ghar" (what the family's WhatsApp link types for her). */
function isExactName(message: string, name: string): boolean {
  const said = plain(message);
  return said === plain(name) || said === withoutGhar(name);
}

/**
 * "Test-3397" or "Sharma 2" is a longer name than "Test home" or "Sharma ghar", so it is not that home.
 * Only when the extra part has a number in it or is joined on with a dash: "Sharma ka menu" still means Sharma.
 */
function saysMoreThan(message: string, name: string): boolean {
  const own = new Set([...plain(name).split(/[\s,.:;!?'"()-]+/), ...HOME_WORDS]);
  let extra = false;
  for (const chunk of plain(message).split(/[\s,.:;!?'"()]+/).filter(Boolean)) {
    const parts = chunk.split("-").filter(Boolean);
    const joined = parts.length > 1 && parts.some((p) => own.has(p));
    for (const p of parts) {
      if (own.has(p)) continue;
      if (!joined && !/\d/.test(p)) return false; // an ordinary word: she is saying something about the home
      extra = true;
    }
  }
  return extra;
}

function askAbout(homes: CookHome[], because: "same_name" | "unknown"): WhichHomeDecision {
  // In visit order.
  const ordered = [...homes].sort((a, b) => (a.slot_start ?? "99").localeCompare(b.slot_start ?? "99"));
  return { kind: "ask", because, options: ordered.map((h, i) => ({ number: i + 1, link_id: h.link_id, name: h.name })) };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function inSlot(home: CookHome, now: string): boolean {
  if (!home.slot_start || !home.slot_end) return false;
  const t = toMinutes(now);
  // A little slack either side: she often messages just before or after.
  return t >= toMinutes(home.slot_start) - 30 && t <= toMinutes(home.slot_end) + 30;
}

// Hindi letters, as the consonants a Roman spelling of the same name would have.
const DEVANAGARI: Record<string, string> = {
  क: "k", ख: "k", ग: "g", घ: "g", ङ: "n", च: "c", छ: "c", ज: "j", झ: "j", ञ: "n",
  ट: "t", ठ: "t", ड: "d", ढ: "d", ण: "n", त: "t", थ: "t", द: "d", ध: "d", न: "n",
  प: "p", फ: "p", ब: "b", भ: "b", म: "m", य: "y", र: "r", ल: "l", व: "v",
  श: "s", ष: "s", स: "s", ह: "h", ळ: "l", "ं": "n", "ँ": "n", "़": "",
};

/**
 * A name's consonants, so "शर्मा" and "Sharma" both read "srm", and "गुप्ता" and "Gupta" both "gpt".
 * Only used when she writes in Hindi letters; Roman names still have to match word for word.
 */
export function nameSkeleton(word: string): string {
  const roman = [...word.toLowerCase()].map((c) => (c in DEVANAGARI ? DEVANAGARI[c] : /[\u0900-\u097f]/.test(c) ? "" : c)).join("");
  return roman
    .replace(/f/g, "p")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/q/g, "k")
    .replace(/[aeiouyh]/g, "")
    .replace(/(.)\1+/g, "$1")
    .replace(/ng$/, "n");
}

export function whichHome(f: WhichHomeFacts): WhichHomeDecision {
  if (f.homes.length === 0) return { kind: "no_homes" };

  // 1. The whole message is a home's name. Several alike: the one spelled exactly so, or we ask.
  const same = f.homes.filter((h) => isSameName(f.message, h.name));
  const spelled = same.length > 1 ? same.filter((h) => isExactName(f.message, h.name)) : same;
  if (spelled.length === 1) return { kind: "home", link_id: spelled[0]!.link_id, because: "named" };
  if (same.length > 1) return askAbout(same, "same_name");

  // Or a home named in the message ("Mehta ghar mein tamatar khatam", or "मेहता").
  const list = f.message.toLowerCase().split(/[\s,.:;!?'"()-]+/).filter(Boolean);
  const words = new Set(list);
  const hindi = /[\u0900-\u097f]/.test(f.message);
  const skeletons = new Set(hindi ? list.map(nameSkeleton).filter((k) => k.length >= 2) : []);
  const matched = f.homes.filter((h) => {
    const tokens = nameTokens(h.name);
    if (!tokens.length) return false;
    if (tokens.every((t) => words.has(t))) return true;
    return hindi && tokens.every((t) => skeletons.has(nameSkeleton(t)));
  });
  // "Test 3397" names both "Test home" (one word) and "Test 3397" (two): the fuller name wins.
  const most = Math.max(0, ...matched.map((h) => nameTokens(h.name).length));
  const fullest = matched.filter((h) => nameTokens(h.name).length === most);
  const named = fullest.filter((h) => !saysMoreThan(f.message, h.name));
  // "Test-3397" with one home called "Test home" and another "3397": each fits half of it, so we ask.
  if (fullest.length > 1 && !named.length) return askAbout(fullest, "same_name");
  if (fullest.length && !named.length) return { kind: "unknown_name", said: f.message.trim() };
  if (named.length === 1) return { kind: "home", link_id: named[0]!.link_id, because: "named" };
  // Several fit equally well: never the conversation before it, that would answer with another home's food.
  if (named.length > 1) return askAbout(named, "same_name");

  // 2. The conversation already open.
  if (f.openConversationLinkId && f.homes.some((h) => h.link_id === f.openConversationLinkId)) {
    return { kind: "home", link_id: f.openConversationLinkId, because: "open_conversation" };
  }

  // 3. Her time slot, only if exactly one home fits.
  const slotted = f.homes.filter((h) => inSlot(h, f.now));
  if (slotted.length === 1) return { kind: "home", link_id: slotted[0]!.link_id, because: "time_slot" };

  // 4. She has only one home.
  if (f.homes.length === 1) return { kind: "home", link_id: f.homes[0]!.link_id, because: "only_home" };

  return askAbout(f.homes, "unknown");
}
