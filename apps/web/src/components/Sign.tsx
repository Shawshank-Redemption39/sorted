// The small signs on buttons, drawn. Never type them as letters (+ − ‹ ✕ ✓): a letter sits where its
// font puts it, a few pixels off the middle, and each phone has its own font for them.
// Every drawing here is exactly in the middle of its 24 by 24 box.
const PATHS = {
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  cross: "M6 6l12 12M18 6 6 18",
  tick: "M5 12.25l4.5 4.5 9.5-9.5",
  back: "M15.5 5l-7 7 7 7",
  next: "M8.5 5l7 7-7 7",
  down: "M5 8.5l7 7 7-7",
} as const;

/** On its own in a button that centres it. With `text`, it stands in a line of words, as tall as they are
 *  (words that can wrap go in one <span> with it, or a flex button sets it beside both lines).
 *  `says`: for people who listen to the screen, when the words beside it don't tell what a tap does. */
export function Sign({ of, size = 18, weight = 2.4, text, says }: { of: keyof typeof PATHS; size?: number; weight?: number; text?: boolean; says?: string }) {
  const drawing = (
    <svg className="sign" width={text ? "1em" : size} height={text ? "1em" : size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={text ? 2.8 : weight} strokeLinecap="round" strokeLinejoin="round" {...(says ? { role: "img", "aria-label": says } : { "aria-hidden": true })}>
      <path d={PATHS[of]} />
    </svg>
  );
  // The span has the height of a line of words, so the sign keeps to the words in any font and any button.
  return text ? <span className="sign-in">{drawing}</span> : drawing;
}
