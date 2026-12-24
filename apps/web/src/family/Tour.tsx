import { useEffect, useState } from "react";
import { Arrow, WelcomeArt } from "./Welcome";
import { Dock } from "../components/Cutout";
import "./start.css";
import { useNavigate } from "react-router-dom";
import QRCode from "qrcode";
import { Top } from "../components/ui";
import { rpc, useFacts } from "../lib/data";
import { addDays, ist, nextCookingDay, planDays, pronouns, shortDay, type HomeFacts } from "../lib/engines";
import { useSuggestDays } from "../lib/suggest";
import { DaysRule } from "./Story";
import { goBack } from "../lib/back";
import { useSession } from "../lib/session";

/** Sorted's WhatsApp number, digits only (Meta's test number in the pilot). */
export const SORTED_WHATSAPP = ((import.meta.env.VITE_SORTED_WHATSAPP as string | undefined) ?? "").replace(/\D/g, "");

export const shortHomeName = (name: string) => name.replace(/\s+(ghar|home|house|family)$/i, "");

/** Once after setup (and from Settings): today pick 2 days, from tomorrow pick 1. The button
 *  opens Today, where the first day waits to be approved; Sorted fills in suggestions while this screen is up. */
export function Tour() {
  const nav = useNavigate();
  const { householdId, active, refresh, isAdmin } = useSession();
  const facts = useFacts(householdId).data;
  useSuggestDays(facts);
  const [busy, setBusy] = useState(false);
  if (!facts) return null;
  const now = new Date();
  const today = ist(now).date;
  const days = planDays(facts, now);
  const open = days.filter((d) => facts.meals.some((m) => m.date === d && m.suggested) || !facts.meals.some((m) => m.date === d && (m.dishes.length || m.no_cooking)));
  // From tomorrow: the next two days are already planned, the day after is the one to pick.
  const tomorrow = addDays(today, 1);
  const after = (d: string) => (facts.schedule && nextCookingDay(d, facts.schedule)) || addDays(d, 1);
  const second = [tomorrow, after(tomorrow), after(after(tomorrow))];
  const replay = Boolean(active?.tour_seen_at);
  const cook = facts.cook?.name ?? "your cook";
  async function finish(to: string) {
    setBusy(true);
    await rpc("mark_tour_seen", { p_household: householdId });
    await refresh();
    nav(to, { replace: true });
  }
  const first = open[0];
  return (
    <div className="page no-nav story start tour-page">
      <WelcomeArt small />
      <div className="start-head">
        <h1 className="hl-big">You're set.</h1>
        <p className="hl-sub">
          {facts.cook?.phone ? `So ${cook} can check the kitchen a day early.` : `Until ${cook} is on Sorted's WhatsApp, you check the kitchen yourself. ${isAdmin ? "Add the number any time in Profile." : "An admin can add the number in Profile."}`}
        </p>
      </div>
      <DaysRule first={days} second={second} later={after(days[days.length - 1] ?? today)} />
      <Dock>
        <button className="btn" disabled={busy} onClick={() => (replay ? goBack(nav, "/settings") : finish("/"))}>
          {replay ? "Done" : first ? `Plan ${days.map(shortDay).join(" and ")}` : "Go to Today"} {!replay && <Arrow />}
        </button>
      </Dock>
    </div>
  );
}

/** Day 1: the family shows the cook how to start, in person. */
export function StartCook() {
  const nav = useNavigate();
  const { householdId } = useSession();
  const facts = useFacts(householdId).data;
  if (!facts) return null;
  return (
    <div className="page no-nav start">
      <Top back="/" />
      <div className="start-head">
        <h1 className="hl-big mid">Show {facts.cook?.name ?? "your cook"}</h1>
      </div>
      <StartCookBody facts={facts} />
      <Dock>
        <button className="btn" onClick={() => goBack(nav, "/")}>
          Done
        </button>
      </Dock>
    </div>
  );
}

export function StartCookBody({ facts }: { facts: HomeFacts }) {
  const cook = facts.cook?.name ?? "your cook";
  const p = pronouns(facts.cook?.gender);
  const word = shortHomeName(facts.household.name);
  const link = SORTED_WHATSAPP ? `https://wa.me/${SORTED_WHATSAPP}?text=${encodeURIComponent(word)}` : null;
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (link) QRCode.toDataURL(link, { margin: 1, width: 220, color: { dark: "#1c1a16", light: "#ffffff" } }).then(setQr);
  }, [link]);
  if (!facts.cook?.phone)
    return <div className="note">Add {cook}'s WhatsApp number first, in Profile, once {p.they} {p.has} agreed. Then come back here to show {p.them} how to start.</div>;
  return (
    <>
      <p className="hl-sub start-lead">Hand {p.them} your phone, or let {p.them} scan this with {p.theirs}. It opens Sorted on WhatsApp with "{word}" already typed. {p.They} press{p.s ? "es" : ""} send.</p>
      {qr && <img className="qr" src={qr} width={220} height={220} alt="QR code to message Sorted on WhatsApp" />}
      {link && (
        <a className="btn secondary start-open" href={link} target="_blank" rel="noreferrer">
          Open on this phone
        </a>
      )}
      {!link && <div className="note">Sorted's WhatsApp number isn't set in this copy of the app yet.</div>}
      <div className="section-title">Say this to {p.them}</div>
      <div className="script">
        "{cook} ji, jab bhi ghar aayein, is number par <b>{word}</b> likh dijiye. Aaj ka menu aa jayega, aur kal ke khane ka saamaan check karke bata dijiye. Jo kam ho, hum mangwa lenge. Phone nahi karna padega."
      </div>
      <div className="note">
        Pilot only: WhatsApp's test number can only reach numbers added in Meta's WhatsApp settings. Add {cook}'s number ({facts.cook?.phone}) there once, with the code {p.they} get{p.s} on {p.their} phone.
      </div>
    </>
  );
}
