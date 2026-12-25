// The first time someone lands on Meals: three quick prompts, one at a time, each skippable, each
// saying where it lives for later. Add your family, send the cook the link (only if it wasn't sent
// in setup), connect Zepto. Never during setup: setup stays short.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Sheet } from "../components/ui";
import type { HomeFacts } from "../lib/engines";
import { useZepto } from "../lib/zepto";
import { useSession } from "../lib/session";
import { cookInviteText, cookLinkSentKey } from "./Setup";
import { joinLinkFor, joinShareText } from "./People";

type Prompt = "family" | "cook" | "zepto";
const doneKey = (home: string) => `sorted-first-prompts-${home}`;

function readDone(home: string): Prompt[] {
  try {
    return JSON.parse(localStorage.getItem(doneKey(home)) ?? "[]");
  } catch {
    return [];
  }
}

export function FirstPrompts({ f }: { f: HomeFacts }) {
  const home = f.household.id;
  const nav = useNavigate();
  const { isAdmin } = useSession();
  const z = useZepto(home).data;
  const [done, setDone] = useState<Prompt[]>(() => readDone(home));
  const [copied, setCopied] = useState(false);
  const finish = (p: Prompt) => {
    const next = [...done, p];
    localStorage.setItem(doneKey(home), JSON.stringify(next));
    setDone(next);
    setCopied(false);
  };
  const cookText = cookInviteText(f);
  const cookSent = Boolean(f.cook?.consent_at) || localStorage.getItem(cookLinkSentKey(home)) === "1";
  const wanted: Prompt[] = ["family"];
  if (f.cook?.phone && !cookSent && cookText) wanted.push("cook");
  if (z && !(z.connected && !z.needs_signin)) wanted.push("zepto");
  const now = wanted.find((p) => !done.includes(p));
  if (!now || (now === "zepto" && !z)) return null;
  const later = (
    <button className="btn ghost" onClick={() => finish(now)}>
      Later
    </button>
  );
  const where = <span className="small muted">You'll always find this in {now === "zepto" ? "Groceries" : "House"}.</span>;
  const cook = f.cook?.name ?? "your cook";

  // One sheet each, so the phone's back closes the second prompt too instead of leaving the page.
  return (
    <Sheet key={now} onClose={() => finish(now)}>
      {now === "family" && (
        <>
          <h3>Who else is in your home?</h3>
          <span className="small muted">Send them your home's link. They tap it, and {isAdmin ? "you let them in" : "an admin lets them in"}.</span>
          <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(joinShareText(f.household.name, f.household.house_code))}`} target="_blank" rel="noreferrer" onClick={() => setTimeout(() => finish("family"), 400)}>
            Share on WhatsApp
          </a>
          <button
            className="btn secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(joinLinkFor(f.household.house_code));
                setCopied(true);
                setTimeout(() => finish("family"), 900);
              } catch {
                finish("family");
              }
            }}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
          {later}
          {where}
        </>
      )}
      {now === "cook" && (
        <>
          <h3>Send {cook} the link</h3>
          <span className="small muted">One tap opens WhatsApp with a short, polite message. {cook} taps the link inside and presses send.</span>
          <a
            className="btn"
            href={`https://wa.me/${f.cook?.phone?.replace(/\D/g, "") ?? ""}?text=${encodeURIComponent(cookText ?? "")}`}
            target="_blank"
            rel="noreferrer"
            onClick={() => {
              localStorage.setItem(cookLinkSentKey(home), "1");
              setTimeout(() => finish("cook"), 400);
            }}
          >
            Send on WhatsApp
          </a>
          {later}
          {where}
        </>
      )}
      {now === "zepto" && (
        <>
          <h3>Connect Zepto</h3>
          <span className="small muted">Sorted fills your Zepto cart with what tomorrow's food needs. You check the bill and pay yourself.</span>
          <button
            className="btn"
            onClick={() => {
              finish("zepto");
              nav("/zepto");
            }}
          >
            Connect Zepto
          </button>
          {later}
          {where}
        </>
      )}
    </Sheet>
  );
}
