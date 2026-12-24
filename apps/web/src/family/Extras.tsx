// Two helpers that used to sit at the bottom of Today. They live in Profile now, so Today holds
// only the next meal, the money and the one thing that needs you.
import { Icon } from "../components/ui";
import type { HomeFacts } from "../lib/engines";
import { checkMessage, todayMenu } from "../../../../packages/engines/src/conversation/cook.ts";

/** Fallback when the cook can't use the bot: send the menu and the check from the family's own WhatsApp. */
export function ShareMenu({ facts }: { facts: HomeFacts }) {
  const now = new Date();
  const parts = [...todayMenu(facts, now).replies, ...checkMessage(facts, now, { onlyIfPicked: true }).replies].map((r) => r.body);
  if (!parts.length) return null;
  const text = parts.join("\n\n");
  return (
    <a className="btn secondary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
      <Icon name="whatsapp" /> Share menu on WhatsApp
    </a>
  );
}

export function NotifyOptIn() {
  if (typeof Notification === "undefined" || Notification.permission !== "default") return null;
  return (
    <button className="btn ghost" onClick={() => Notification.requestPermission()}>
      <Icon name="bell" /> Alert me on this phone while Sorted is open
    </button>
  );
}

