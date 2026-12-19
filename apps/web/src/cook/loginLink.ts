// The cook's WhatsApp sign-in link lands on the app with this in the address. Kept apart from the
// cook's screens so the family's side can check for it without loading them.
export const LOGIN_HASH = "#cook-login=";
export const isCookLoginLink = (hash: string) => hash.startsWith(LOGIN_HASH);
