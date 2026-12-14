// Family usernames: unique within a home, compared without case or extra spaces.

export function normalizeUsername(input: string): string | null {
  const name = input.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 30) return null;
  // Letters in any script, digits, spaces, dot, dash, apostrophe.
  if (!/^[\p{L}\p{M}\p{N} .'-]+$/u.test(name)) return null;
  return name;
}

export function usernameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
