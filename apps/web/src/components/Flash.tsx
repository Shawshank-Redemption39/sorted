// A short "Saved" line that survives the move to another page: the page that saved is gone by the
// time it shows, so the app itself draws it. The next move after that takes it away, so it never
// covers the buttons of a page it says nothing about.
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useToast } from "./ui";

let show: ((text: string | null) => void) | null = null;
/** null takes away the line that is showing, once it is no longer true. */
export const flash = (text: string | null) => show?.(text);

export function Flash() {
  const toast = useToast();
  const { show: set } = toast;
  const { pathname } = useLocation();
  const since = useRef(0);
  useEffect(() => {
    show = (text) => {
      since.current = Date.now();
      set(text ? { text } : null);
    };
    return () => {
      show = null;
    };
  }, [set]);
  useEffect(() => {
    if (Date.now() - since.current > 800) set(null);
  }, [pathname, set]);
  return toast.node;
}
