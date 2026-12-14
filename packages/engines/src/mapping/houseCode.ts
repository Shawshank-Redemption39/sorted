// House codes: 8 characters from 31 letters and digits that are hard to confuse.
// Left out: 0 and O, 1 and I and L. 31^8 is about 852 billion possible codes.

export const HOUSE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const HOUSE_CODE_LENGTH = 8;

if (HOUSE_CODE_ALPHABET.length !== 31) {
  throw new Error("house code alphabet must have 31 characters");
}

/** Make a new random house code. `randomBytes` is injectable for tests. */
export function generateHouseCode(
  randomBytes: (n: number) => Uint8Array = defaultRandomBytes,
): string {
  let code = "";
  // Rejection sampling keeps every character equally likely (248 = 31 * 8).
  while (code.length < HOUSE_CODE_LENGTH) {
    const bytes = randomBytes(HOUSE_CODE_LENGTH * 2);
    for (const b of bytes) {
      if (b < 248 && code.length < HOUSE_CODE_LENGTH) {
        code += HOUSE_CODE_ALPHABET[b % 31];
      }
    }
  }
  return code;
}

function defaultRandomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/**
 * Clean up a code the way a person might type or read it out:
 * lower case, spaces, dashes, and the look-alikes 0/O, 1/I/L.
 * Returns null if it still isn't a valid code.
 */
export function normalizeHouseCode(input: string): string | null {
  const cleaned = input
    .toUpperCase()
    .replace(/[\s\-_.]/g, "");
  // 0/O and 1/I/L are not in the alphabet. We cannot know which the person
  // meant, so a code containing them is invalid rather than guessed.
  if (cleaned.length !== HOUSE_CODE_LENGTH) return null;
  for (const ch of cleaned) {
    if (!HOUSE_CODE_ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

/** "KX7M42RD" -> "KX7M-42RD", easier to read out loud. */
export function formatHouseCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Pull a house code out of a WhatsApp message like "JOIN KX7M42RD" or "join kx7m-42rd". */
export function extractJoinCode(message: string): string | null {
  const m = message.trim().match(/^(?:join|जॉइन|जोइन)\s*[:\-]?\s*([a-z0-9][a-z0-9\s\-]{6,12})$/i);
  if (!m || !m[1]) return null;
  return normalizeHouseCode(m[1]);
}
