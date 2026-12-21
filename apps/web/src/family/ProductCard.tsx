// A product's own card, like Zepto's product page: the big photo (swipe or tap the small ones for
// more), name, pack, price and what Zepto says about it. Opened by tapping a product's photo
// anywhere a product can be picked: the Groceries shelf, the search suggestions, the cart and
// "choose a brand". It only shows; adding goes through the same buttons the shelf uses.
import { useState, type ReactNode } from "react";
import { Sheet } from "../components/ui";
import { paiseText } from "../lib/engines";
import { perUnit, sized } from "./Zepto";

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
  const [at, setAt] = useState(0);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const pic = pics[at];
  const per = perUnit(p);
  const off = p.mrpPaise && p.mrpPaise > p.pricePaise ? Math.round(((p.mrpPaise - p.pricePaise) / p.mrpPaise) * 100) : 0;
  const rating = typeof p.rating === "number" && p.rating > 0 ? p.rating : null;
  return (
    <Sheet onClose={onClose}>
      <div className="zp-scope zp-pcard" aria-label={p.name}>
        <div className="zp-big">
          {pic && !broken[pic] ? (
            <img src={broken[`s:${pic}`] ? pic : sized(pic, 720)} alt={p.name} onError={() => setBroken((b) => (b[`s:${pic}`] ? { ...b, [pic]: true } : { ...b, [`s:${pic}`]: true }))} />
          ) : (
            <span className="none">Zepto has no photo of this one</span>
          )}
          {off > 0 && <span className="zp-off">{off}% off</span>}
        </div>
        {pics.length > 1 && (
          <div className="zp-pics" role="tablist" aria-label="More photos">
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
            <span className="zp-sub">Zepto didn't send more details for this one. The photo, pack and price are Zepto's own.</span>
          )}
        </div>
        <p className="zp-cap">Price and stock from Zepto near you, right now.</p>
      </div>
    </Sheet>
  );
}
