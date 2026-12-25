// The menu for someone who isn't on Sorted: opens WhatsApp with it written out.
import { useEffect, useState } from "react";
import { Icon } from "../components/ui";
import type { HomeFacts } from "../lib/engines";

// The cook's words are big and only this line needs them, so they come after Meals has shown.
type Words = Pick<typeof import("../../../../packages/engines/src/conversation/cook.ts"), "todayMenu" | "checkMessage">;
let words: Words | null = null;

export function ShareMenu({ facts }: { facts: HomeFacts }) {
  const [w, setW] = useState(words);
  useEffect(() => {
    // Named here, so the build leaves out the rest of the bot's conversation.
    if (!w) import("../../../../packages/engines/src/conversation/cook.ts").then(({ todayMenu, checkMessage }) => setW((words = { todayMenu, checkMessage })), () => {});
  }, [w]);
  if (!w) return null;
  const now = new Date();
  const parts = [...w.todayMenu(facts, now).replies, ...w.checkMessage(facts, now, { onlyIfPicked: true }).replies].map((r) => r.body);
  if (!parts.length) return null;
  const text = parts.join("\n\n");
  return (
    <a className="row-link" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
      <span className="grow stack tight">
        <b>Send the menu on WhatsApp</b>
        <span className="sub">For anyone who isn't on Sorted</span>
      </span>
      <Icon name="right" />
    </a>
  );
}
