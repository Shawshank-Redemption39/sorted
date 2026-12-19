// The family's words about the cook follow what the home said about the cook's gender.
// Not said (the default): "they". The cook's own side never uses these: it speaks to the
// cook directly ("aap"), which has no gender.

import type { CookGender } from "../../../shared/src/index.ts";

export interface Pronouns {
  they: string; // she / he / they
  They: string;
  them: string; // her / him / them
  their: string; // her / his / their
  Their: string;
  theirs: string; // hers / his / theirs
  themself: string; // herself / himself / themself
  /** Verb ending after the pronoun: "check" + s → "she checks", "they check". */
  s: string;
  is: string; // is / are
  has: string; // has / have
  theyre: string; // she's / he's / they're
  theyll: string; // she'll / he'll / they'll
}

const FEMALE: Pronouns = { they: "she", They: "She", them: "her", their: "her", Their: "Her", theirs: "hers", themself: "herself", s: "s", is: "is", has: "has", theyre: "she's", theyll: "she'll" };
const MALE: Pronouns = { they: "he", They: "He", them: "him", their: "his", Their: "His", theirs: "his", themself: "himself", s: "s", is: "is", has: "has", theyre: "he's", theyll: "he'll" };
const NEUTRAL: Pronouns = { they: "they", They: "They", them: "them", their: "their", Their: "Their", theirs: "theirs", themself: "themself", s: "", is: "are", has: "have", theyre: "they're", theyll: "they'll" };

/** The words for a cook of this gender; anything else, including not said, is "they". */
export function pronouns(gender: CookGender | undefined): Pronouns {
  return gender === "female" ? FEMALE : gender === "male" ? MALE : NEUTRAL;
}
