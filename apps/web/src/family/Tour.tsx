import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import QRCode from "qrcode";
import { Top } from "../components/ui";
import { rpc, useFacts } from "../lib/data";
import { clock, pronouns, type HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";

/** Sorted's WhatsApp number, digits only (Meta's test number in the pilot). */
export const SORTED_WHATSAPP = ((import.meta.env.VITE_SORTED_WHATSAPP as string | undefined) ?? "").replace(/\D/g, "");

export const shortHomeName = (name: string) => name.replace(/\s+(ghar|home|house|family)$/i, "");

/** Four cards, once after setup. Replay from Settings. */
export function Tour() {
  const nav = useNavigate();
  const { householdId, refresh } = useSession();
  const facts = useFacts(householdId).data;
  const [i, setI] = useState(0);
  if (!facts) return null;
  const cook = facts.cook?.name ?? "Your cook";
  const p = pronouns(facts.cook?.gender);
  const at = clock(facts.schedule?.arrives_at ?? "10:30");
  const cards = [
    {
      art: (
        <div className="loop" style={{ width: "86%" }}>
          <div><b>1</b>You pick</div>
          <div><b>2</b>{cook} checks</div>
          <div><b>4</b>{p.They} cook{p.s}</div>
          <div><b>3</b>You buy</div>
        </div>
      ),
      title: `You pick. ${cook} checks. You buy. ${p.They} cook${p.s}.`,
      body: "That's the whole thing. No phone call about food.",
    },
    { art: "🕥", title: `Pick before ${cook} comes`, body: `${cook} comes at ${at}. Pick the next day's food before that. ${p.They} check${p.s} the kitchen for it while ${p.theyre} there, and you get the rest of the day to buy what's missing.` },
    { art: "📝", title: "Picked late? You check", body: `If you pick after ${p.they} ${p.has} left, Sorted shows you the ingredients. Tap what you don't have and it goes on your list.` },
    { art: "🛒", title: "Bought it? One tap", body: `When ${p.they} say${p.s} something is missing, it shows up here and on your list the same minute. Tap Bought when it's in the kitchen.` },
  ];
  const last = i === cards.length - 1;
  async function finish() {
    await rpc("mark_tour_seen", { p_household: householdId });
    await refresh();
    nav("/", { replace: true }); // the cook's link was offered at the end of setup, and is always in Profile
  }
  const c = cards[i]!;
  return (
    <div className="page no-nav">
      <Top right={<button className="link" onClick={finish}>Skip</button>} />
      <div className="tour">
        <div className="art">{c.art}</div>
        <h2>{c.title}</h2>
        <p className="muted">{c.body}</p>
        <div className="dots">
          {cards.map((_, k) => (
            <span key={k} className={k === i ? "on" : ""} />
          ))}
        </div>
      </div>
      <div className="bottom-bar">
        <button className="btn" onClick={() => (last ? finish() : setI(i + 1))}>
          {last ? (facts?.cook?.phone ? "Next: show " + cook : "Start using Sorted") : "Next"}
        </button>
      </div>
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
    <div className="page no-nav">
      <Top back="/" title={`Show ${facts.cook?.name ?? "your cook"}`} />
      <StartCookBody facts={facts} />
      <div className="bottom-bar">
        <button className="btn" onClick={() => nav("/", { replace: true })}>
          Done
        </button>
      </div>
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
    return <div className="note">Add {cook}'s WhatsApp number first, in Settings, once {p.they} {p.has} agreed. Then come back here to show {p.them} how to start.</div>;
  return (
    <>
      <p className="muted">Hand {p.them} your phone, or let {p.them} scan this with {p.theirs}. It opens Sorted on WhatsApp with "{word}" already typed. {p.They} press{p.s ? "es" : ""} send.</p>
      {qr && <img className="qr" src={qr} width={220} height={220} alt="QR code to message Sorted on WhatsApp" />}
      {link && (
        <a className="btn secondary" href={link} target="_blank" rel="noreferrer">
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
