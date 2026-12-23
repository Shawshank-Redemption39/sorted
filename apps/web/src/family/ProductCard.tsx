// A product's own card, like Zepto's product page: the big photo (swipe or tap the small ones for
// more), name, pack, price and what Zepto says about it. Opened by tapping a product's photo
// anywhere a product can be picked: the Groceries shelf, the search suggestions, the cart and
// "choose a brand". It only shows; adding goes through the same buttons the shelf uses.
// Produce Sorted has a cut-out of (potato, onion, coriander…) leads with that cut-out in its stoneware
// dish; Zepto's own photos are one tap away underneath. Anything else shows Zepto's photo on a round
// white dish.
import { useState, type ReactNode } from "react";
import { Sheet } from "../components/ui";
import { paiseText } from "../lib/engines";
import { Ing } from "../components/Plate";
import { cutoutOf, perUnit, produceOf, sized } from "./Zepto";
import "./shop.css";

export interface CardProduct {
  name: string;
  brand?: string | null;
  pack: string | null;
  pricePaise: number;
  mrpPaise?: number | null;
  inStock?: boolean;
  image: string | null;
  images?: string[];
  info?: { label: string; text: string }[];
  rating?: number | null;
  ratingCount?: number | null;
}

const countText = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));

export function ProductCard({ p, onClose, action, note }: { p: CardProduct; onClose: () => void; action?: ReactNode; note?: ReactNode }) {
  const pics = [...new Set([p.image, ...(p.images ?? [])].filter((x): x is string => Boolean(x)))];
  const produce = produceOf(p.name);
  // When Zepto has no photo (or it won't load), Sorted's own cut-out of the thing stands in, as on the shelf.
  const ours = cutoutOf(p.name);
  // -1: Sorted's cut-out of the produce; 0 and up: Zepto's photos.
  const [at, setAt] = useState(produce ? -1 : 0);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const pic = at >= 0 ? pics[at] : undefined;
  const showOurs = Boolean((at < 0 && produce) || (ours && (!pic || broken[pic])));
  const per = perUnit(p);
  const off = p.mrpPaise && p.mrpPaise > p.pricePaise ? Math.round(((p.mrpPaise - p.pricePaise) / p.mrpPaise) * 100) : 0;
  const rating = typeof p.rating === "number" && p.rating > 0 ? p.rating : null;
  return (
    <Sheet onClose={onClose}>
      <div className="zp-scope zp-pcard" aria-label={p.name}>
        <div className="zp-big">
          {showOurs ? (
            <span className="cut">
              <Ing id={at < 0 && produce ? produce : ours} name={p.name} size={220} />
            </span>
          ) : (
            <span className="dish">
              {pic && !broken[pic] ? (
                <img src={broken[`s:${pic}`] ? pic : sized(pic, 720)} alt={p.name} onError={() => setBroken((b) => (b[`s:${pic}`] || sized(pic, 720) === pic ? { ...b, [pic]: true } : { ...b, [`s:${pic}`]: true }))} />
              ) : (
                <span className="none">Zepto has no photo of this one</span>
              )}
            </span>
          )}
          {off > 0 && <span className="zp-off">{off}% off</span>}
        </div>
        {(pics.length > 1 || (produce && pics.length > 0)) && (
          <div className="zp-pics" role="tablist" aria-label="More photos">
            {produce && (
              <button role="tab" aria-selected={at < 0} aria-label="Sorted's picture" className={`dishpick${at < 0 ? " on" : ""}`} onClick={() => setAt(-1)}>
                <Ing id={produce} name={p.name} size={52} />
              </button>
            )}
            {pics.map((u, n) => (
              <button key={u} role="tab" aria-selected={n === at} aria-label={`Photo ${n + 1} of ${pics.length}`} className={n === at ? "on" : ""} onClick={() => setAt(n)}>
                <img src={sized(u, 120)} alt="" loading="lazy" onError={(e) => ((e.currentTarget as HTMLImageElement).src = u)} />
              </button>
            ))}
          </div>
        )}
        <div className="zp-pinfo">
          {p.brand && <span className="zp-lbl">{p.brand}</span>}
          <h2 className="zp-pname">{p.name}</h2>
          <span className="zp-sub">{[p.pack, per?.text].filter(Boolean).join(" · ")}</span>
          {rating !== null && (
            <span className="zp-stars" aria-label={`Rated ${rating.toFixed(1)} out of 5`}>
              ★ {rating.toFixed(1)}
              {p.ratingCount ? <i> ({countText(p.ratingCount)} ratings)</i> : null}
            </span>
          )}
          <div className="zp-between" style={{ marginTop: 6 }}>
            <span className="zp-price big">
              {paiseText(p.pricePaise)}
              {off > 0 && p.mrpPaise ? <s>MRP {paiseText(p.mrpPaise)}</s> : null}
            </span>
            {p.inStock === false ? <span className="zp-sub">Out of stock</span> : action}
          </div>
          {note}
        </div>
        <div className="zp-card pad zp-about">
          <span className="zp-lbl">About this product</span>
          {p.info?.length ? (
            p.info.map((r) => (
              <div key={r.label} className="zp-fact">
                <b>{r.label}</b>
                <span>{r.text}</span>
              </div>
            ))
          ) : (
            <span className="zp-sub">Zepto didn't send more details for this one. The pack and price are Zepto's own{showOurs ? "; the picture is Sorted's" : ", and so is the photo"}.</span>
          )}
        </div>
        <p className="zp-cap">Price and stock from Zepto near you, right now.</p>
      </div>
    </Sheet>
  );
}
