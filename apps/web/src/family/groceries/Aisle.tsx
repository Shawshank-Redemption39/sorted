// One aisle of Zepto, with the others down the side. Zepto has a search and nothing else, so an aisle
// is a search Sorted runs. Looking never orders.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sheet } from "../../components/ui";
import { paiseText } from "../../lib/engines";
import { friendlyError } from "../../lib/supabase";
import { shelfQuery, type ShopProduct } from "../../lib/zepto";
import { ProductCard } from "../ProductCard";
import { perUnit } from "../Zepto";
import { Add, Back, Down, Find, Photo, SheetHead, Steps } from "./parts";
import { AISLES, type Shop } from "./useShop";

const SORTS = ["Usual order", "Top rated", "Lowest price", "Best price per kg or litre", "Biggest discount"] as const;
type Sort = (typeof SORTS)[number];
const off = (p: ShopProduct) => (p.mrpPaise && p.mrpPaise > p.pricePaise ? 1 - p.pricePaise / p.mrpPaise : 0);
// A few people's five stars say less than many people's four and a half.
const stars = (p: ShopProduct) => (p.rating ?? 0) - ((p.ratingCount ?? 20) < 20 ? 5 : 0);
const BY: Record<Sort, ((a: ShopProduct, b: ShopProduct) => number) | null> = {
  "Usual order": null,
  "Top rated": (a, b) => stars(b) - stars(a),
  "Lowest price": (a, b) => a.pricePaise - b.pricePaise,
  "Best price per kg or litre": (a, b) => (perUnit(a)?.value ?? 1e9) - (perUnit(b)?.value ?? 1e9),
  "Biggest discount": (a, b) => off(b) - off(a),
};

/** Where each aisle was left, so coming back from the cart finds the same place. */
const left = new Map<string, number>();

export function Aisle({ shop, at, onGo, onBack, onFind }: { shop: Shop; at: string; onGo: (key: string) => void; onBack: () => void; onFind: () => void }) {
  const aisle = AISLES.find((a) => a.key === at) ?? AISLES[0]!;
  const shelf = useQuery(shelfQuery(shop.household, aisle.q));
  const [sort, setSort] = useState<Sort>("Usual order");
  const [mine, setMine] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [card, setCard] = useState<ShopProduct | null>(null);
  const all = shelf.data;
  const rated = all?.some((p) => p.rating);
  const products = useMemo(() => {
    const list = (all ?? []).map((p) => ({ ...p, bought: p.bought || shop.bought.has(p.variantId) })).filter((p) => !mine || p.bought);
    // Sold out goes last, whatever the order.
    return (BY[sort] ? list.sort(BY[sort]!) : list).sort((a, b) => Number(b.inStock) - Number(a.inStock));
  }, [all, sort, mine, shop.bought]);

  const pane = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pane.current) pane.current.scrollTop = left.get(at) ?? 0;
    rail.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const count = (p: ShopProduct) => {
    const n = shop.cart.qty(p.variantId);
    return n ? <Steps name={p.name} n={n} onSet={(x) => shop.cart.set(p, x)} /> : p.inStock ? <Add name={p.name} onClick={() => shop.cart.set(p, 1)} /> : null;
  };
  return (
    <>
      <div className="g-over" role="region" aria-label={aisle.name}>
        <div className="g-bar">
          <button className="g-ib" onClick={onBack} aria-label="Back">
            <Back />
          </button>
          <h2>{aisle.name}</h2>
          <button className="tab-link" onClick={() => setSorting(true)}>
            {mine || sort !== "Usual order" ? "Sorted" : "Sort"} <Down />
          </button>
          <button className="g-ib" onClick={onFind} aria-label="Search">
            <Find />
          </button>
        </div>
        <div className="g-aisle">
          <div className="g-rail" ref={rail}>
            {AISLES.map((a) => (
              <button key={a.key} className={a.key === at ? "on" : ""} aria-current={a.key === at ? "true" : undefined} onClick={() => onGo(a.key)}>
                <AislePhoto shop={shop} a={a} />
                {a.name}
              </button>
            ))}
          </div>
          <div className="g-shelf" ref={pane} onScroll={(e) => left.set(at, e.currentTarget.scrollTop)}>
            {shelf.error && !all && (
              <>
                <p className="g-note">{friendlyError(shelf.error)}</p>
                <button className="tab-link" onClick={() => void shelf.refetch()}>
                  Try again
                </button>
              </>
            )}
            {all && !products.length && (
              <>
                <p className="g-note">{mine ? "Nothing here that you bought before." : "Zepto has nothing in this aisle near you right now."}</p>
                {mine && (
                  <button className="tab-link" onClick={() => setMine(false)}>
                    Show the whole aisle
                  </button>
                )}
              </>
            )}
            <div className="g-grid">
              {shelf.isPending && [0, 1, 2, 3, 4, 5].map((n) => <div key={n} className="g-tile ghost"><span className="g-pic" /></div>)}
              {products.map((p) => (
                <div key={p.variantId} className={`g-tile${p.inStock ? "" : " out"}${shop.cart.qty(p.variantId) ? " on" : ""}`}>
                  <button className="g-pic" onClick={() => setCard(p)} aria-label={`${p.name}: photo and details`}>
                    <Photo big image={p.image} shelf={aisle.shelf} />
                  </button>
                  <span className="g-ctl">{count(p)}</span>
                  <b className="two">{p.name}</b>
                  <span className="g-quiet">{p.inStock ? p.pack : "Out of stock"}</span>
                  <span className="g-price">{paiseText(p.pricePaise)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {card && <ProductCard p={card} onClose={() => setCard(null)} action={count(card)} />}
      {sorting && (
        <Sheet onClose={() => setSorting(false)}>
          <div className="g-sheet">
            <SheetHead title="Sort" onClose={() => setSorting(false)} />
            <div className="g-sbody">
              <div role="radiogroup" aria-label="Sort by">
                {SORTS.filter((s) => s !== "Top rated" || rated).map((s) => (
                  <button key={s} className={`g-pick${s === sort ? " on" : ""}`} role="radio" aria-checked={s === sort} onClick={() => setSort(s)}>
                    <span className="g-dot" />
                    <span className="g-t">
                      <b>{s}</b>
                    </span>
                  </button>
                ))}
              </div>
              <button className={`g-pick${mine ? " on" : ""}`} role="switch" aria-checked={mine} onClick={() => setMine(!mine)}>
                <span className="g-dot sq" />
                <span className="g-t">
                  <b>Only what we bought before</b>
                </span>
              </button>
            </div>
            <div className="g-sfoot">
              <button className="g-big" onClick={() => setSorting(false)}>
                Show
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** The first thing on the aisle's own shelf, once Zepto has sent it. */
export function AislePhoto({ shop, a }: { shop: Shop; a: (typeof AISLES)[number] }) {
  return (
    <span className="g-ph">
      <Photo big image={shop.aisles.of(a.q)?.find((p) => p.inStock && p.image)?.image} item_id={a.item} shelf={a.shelf} />
    </span>
  );
}
