// The dark strip above the tabs: the one thing to do next on this tab, most urgent first, with one
// button. When several wait it says "1 of 3" and "Next" shows the others. Nothing to do: no strip.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Sheet, Strip } from "../components/ui";

export interface Need {
  key: string;
  title: string;
  sub: string;
  /** Opens a page… */
  to?: string;
  /** …or a pop-up… */
  sheet?: (close: () => void) => ReactNode;
  /** …or answers right in the strip. */
  act?: ReactNode;
  /** The button's word, for `to` and `sheet`. */
  word?: string;
}

/** `over` takes the strip's place for a moment: an answer just given, with its Undo. */
export function useNeedStrip(needs: Need[], over?: ReactNode): { strip: ReactNode; sheet: ReactNode } {
  const [at, setAt] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const i = Math.max(0, needs.findIndex((n) => n.key === at));
  const need = needs[i];
  const shown = open ? needs.find((n) => n.key === open) : undefined;
  // A pop-up whose ask has been answered closes by itself.
  useEffect(() => {
    if (open && !shown) setOpen(null);
  }, [open, shown]);
  const close = () => setOpen(null);
  const strip =
    over ??
    (need ? (
      <Strip
        kicker={
          needs.length > 1 && (
            <>
              {i + 1} of {needs.length}
              <button onClick={() => setAt(needs[(i + 1) % needs.length]!.key)} aria-label="Show the next thing">
                Next
              </button>
            </>
          )
        }
        title={need.title}
        sub={need.sub}
        act={
          need.act ??
          (need.to ? (
            <Link className="strip-pill" to={need.to}>
              {need.word}
            </Link>
          ) : (
            <button className="strip-pill" onClick={() => setOpen(need.key)}>
              {need.word ?? "See"}
            </button>
          ))
        }
      />
    ) : null);
  return { strip, sheet: shown?.sheet ? <Sheet onClose={close}>{shown.sheet(close)}</Sheet> : null };
}
