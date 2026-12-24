// A short "Saved" line that survives the move to another page: the page that saved is gone by the
// time it shows, so the app itself draws it.
import { useEffect } from "react";
import { useToast } from "./ui";

let show: ((text: string) => void) | null = null;
export const flash = (text: string) => show?.(text);

export function Flash() {
  const toast = useToast();
  const { show: set } = toast;
  useEffect(() => {
    show = (text) => set({ text });
    return () => {
      show = null;
    };
  }, [set]);
  return toast.node;
}
