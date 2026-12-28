// The pieces every Groceries page is made of: a photo on white, the plus and the minus-count-plus on
// it, a tile for a wall of three, and a line for a list.
import { memo, useState, type ReactNode } from "react";
import { paiseText } from "../../lib/engines";
import { Ing } from "../../components/Plate";
import { cutoutOf, produceOf, sized } from "../Zepto";
import { BagMark } from "../ZeptoBag";
import type { Pick, Thing } from "./useShop";
import "../groceries.css";
import { Sign } from "../../components/Sign";

const svg = (d: ReactNode, size: number, width = 2.4) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
export const Plus = () => <Sign of="plus" />;
const Minus = () => <Sign of="minus" />;
export const Cross = () => <Sign of="cross" weight={2} />;
export const Find = () => svg(<><circle cx="10.5" cy="10.5" r="7" /><path d="M16 16l4.5 4.5" /></>, 20, 2.2);
export const Back = () => <Sign of="back" size={22} />;
export const Next = () => <Sign of="next" weight={2.2} />;
export const Down = () => <Sign of="down" size={14} weight={2.6} />;
const Tick = () => <Sign of="tick" weight={2.8} />;

/** A whole aisle, when Zepto has sent no photo yet: one thing off that shelf. */
const OF_SHELF: Record<string, string> = { dals: "toor_dal", oils: "cooking_oil", masalas: "garam_masala", bakery: "bread" };

export interface Seen {
  name?: string;
  image?: string | null;
  item_id?: string | null;
  shelf?: string | null;
}

/** A sheet's title, with its way out. */
export function SheetHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="g-shead">
      <h2>{title}</h2>
      <button className="g-ib" onClick={onClose} aria-label="Close">
        <Cross />
      </button>
    </div>
  );
}

/** Sorted's own cut-out for vegetables and other loose things, Zepto's photo for anything in a pack, and
 *  Sorted's dish of it when there is no photo, or a small paper bag when Sorted has never seen it. `real`: always Zepto's photo first, for comparing packs. */
export const Photo = memo(function Photo({ image, item_id, name, shelf, real, big }: Seen & { big?: boolean; real?: boolean }) {
  const [broken, setBroken] = useState<Record<string, true>>({});
  const loose = !real && produceOf(item_id);
  const small = !loose && image && sized(image, big ? 240 : 120);
  const src = (loose ? [] : [small, image]).find((s) => s && !broken[s]);
  if (src) return <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken((b) => ({ ...b, [src]: true }))} />;
  const ours = loose || cutoutOf(item_id, name, shelf && !name && !item_id ? OF_SHELF[shelf] : null);
  return ours ? <Ing id={ours} name={ours} size={big ? 110 : 60} /> : <BagMark />;
});

export function Steps({ name, n, onSet }: { name: string; n: number; onSet: (n: number) => void }) {
  return (
    <span data-look-ok="on the picture, by design" className="g-step" role="group" aria-label={`How many ${name}`}>
      <button onClick={() => onSet(n - 1)} aria-label={n > 1 ? `One less ${name}` : `Take out ${name}`}>
        <Minus />
      </button>
      <span>{n}</span>
      <button disabled={n >= 20} onClick={() => onSet(n + 1)} aria-label={`One more ${name}`}>
        <Plus />
      </button>
    </span>
  );
}

export function Add({ name, on, onClick, disabled }: { name: string; on?: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button data-look-ok="on the picture, which does the same" className={`g-add${on ? " on" : ""}`} onClick={onClick} disabled={disabled} aria-pressed={on} aria-label={on === undefined ? `Add ${name}` : `${name}: ${on ? "on your list, tap to undo" : "finished"}`}>
      <i>{on ? <Tick /> : <Plus />}</i>
    </button>
  );
}

const Wait = () => <i className="g-wait" />;

/** The pack, as a choice when there is one to make. */
function Pack({ t, pick, onOpen }: { t: Thing; pick: Pick; onOpen: () => void }) {
  if (pick.state === "none")
    return (
      <button className="g-pack" onClick={onOpen}>
        <i>See similar</i>
      </button>
    );
  if (pick.state === "wait") return <span className="g-pack still">Finding the pack</span>;
  if (pick.state === "off") return null;
  return pick.more ? (
    <button className="g-pack" onClick={onOpen} aria-label={`${t.name}: ${pick.line}. Change`}>
      <i>{pick.line}</i>
      <Down />
    </button>
  ) : (
    <span className="g-pack still">{pick.line}</span>
  );
}

const Price = ({ pick }: { pick: Pick }) =>
  pick.state === "ok" ? <span className="g-price">{paiseText(pick.p.pricePaise)}</span> : pick.state === "none" ? <span className="g-quiet">Not on Zepto</span> : pick.state === "wait" ? <span className="g-price"><Wait /></span> : null;

export interface ThingProps {
  t: Thing;
  pick: Pick;
  n: number; // how many are in the cart
  on?: boolean; // for a home without Zepto: it is on the list
  onTap: () => void; // the plus, and the photo when there is no product to open
  onLook?: () => void; // the photo: the product's own page
  onSet: (n: number) => void;
  onOpen: () => void; // other packs
  onNo?: () => void;
  onKeep?: () => void; // the cook's ask that Zepto doesn't have: yes to it all the same
}

export function Tile({ t, pick, n, on, onTap, onLook, onSet, onOpen, onNo, onKeep }: ThingProps) {
  const dead = pick.state === "none" && on === undefined;
  return (
    <div className={`g-tile${n || on ? " on" : ""}${dead ? " out" : ""}`}>
      <button className="g-pic" onClick={dead ? onOpen : (onLook ?? onTap)} disabled={pick.state === "wait" && on === undefined} aria-label={onLook && !dead ? `${t.name}: photo and details` : dead ? `${t.name} is not on Zepto now. See similar` : n || on ? `Take off ${t.name}` : `Add ${t.name}`}>
        <Photo big image={pick.state === "ok" ? pick.p.image : null} item_id={t.item_id} shelf={t.shelf} />
      </button>
      {t.tag && !n && <span className="g-tag" data-look-ok="a label on the picture, by design">{t.tag}</span>}
      {onNo && !n && (
        <button className="g-no" onClick={onNo} aria-label={`Say no to ${t.name}`}>
          <Cross />
        </button>
      )}
      {!dead && <span className="g-ctl">{n ? <Steps name={t.name} n={n} onSet={onSet} /> : <Add name={t.name} on={on} onClick={onTap} disabled={pick.state === "wait" && on === undefined} />}</span>}
      <b>{t.name}</b>
      <Pack t={t} pick={pick} onOpen={onOpen} />
      <Price pick={pick} />
      {dead && onKeep && (
        <button className="tab-link" onClick={onKeep}>
          Keep on list
        </button>
      )}
    </div>
  );
}

/** The ✕ at the end of a line of the shopping list. */
export const OffList = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button className="g-ib quiet" onClick={onClick} aria-label={`Take ${name} off the list`}>
    <Cross />
  </button>
);

/** The same thing as one line of a list. */
export function Line({ t, pick, n, onTap, onLook, onSet, onOpen, onNo, onKeep }: ThingProps) {
  const ok = pick.state === "ok";
  const words = (
    <>
      <span className="g-t">
        <b>{t.name}</b>
        {ok && pick.more ? (
          <span className="g-pack">
            <i>{pick.brand && !pick.line.startsWith(pick.brand) ? `${pick.brand}, ` : ""}{pick.line}</i>
            <Down />
          </span>
        ) : (
          <span>{ok ? pick.line : pick.state === "none" ? "Not on Zepto right now" : "Finding the pack"}</span>
        )}
      </span>
      {ok ? <span className="g-price">{paiseText(pick.p.pricePaise * Math.max(1, n))}</span> : pick.state === "wait" && <Wait />}
    </>
  );
  return (
    <div className="g-row">
      <button className={`g-ph${pick.state === "none" ? " dim" : ""}`} onClick={onLook ?? onOpen} disabled={pick.state === "wait"} aria-label={`${t.name}: photo and details`}>
        <Photo image={ok ? pick.p.image : null} item_id={t.item_id} shelf={t.shelf} />
      </button>
      <button className="g-open" onClick={ok && !pick.more ? (onLook ?? onOpen) : onOpen} disabled={pick.state === "wait"} aria-label={ok && pick.more ? `${t.name}: ${pick.line}. Change` : t.name}>
        {words}
      </button>
      {pick.state === "none" ? (
        <button className="tab-link" onClick={onKeep ?? onOpen}>
          {onKeep ? "Keep on list" : "See similar"}
        </button>
      ) : n ? (
        <Steps name={t.name} n={n} onSet={onSet} />
      ) : (
        <Add name={t.name} onClick={onTap} disabled={!ok} />
      )}
      {onNo && !n && <OffList name={t.name} onClick={onNo} />}
    </div>
  );
}
