// The menu for someone who isn't on Sorted: opens WhatsApp with it written out.
import { Icon } from "../components/ui";
import type { HomeFacts } from "../lib/engines";
import { checkMessage, todayMenu } from "../../../../packages/engines/src/conversation/cook.ts";

export function ShareMenu({ facts }: { facts: HomeFacts }) {
  const now = new Date();
  const parts = [...todayMenu(facts, now).replies, ...checkMessage(facts, now, { onlyIfPicked: true }).replies].map((r) => r.body);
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
