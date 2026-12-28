// One product: its photos, its other sizes, what is like it and what is cooked with it, each with its
// own plus. The price and Add to cart stay in sight. Tapping another product shows that one here.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Sheet } from "../../components/ui";
import type { EditProduct } from "../../lib/cartEdits";
import { cookedWith, countText, itemOfProduct, otherPacks, paiseText, similarProducts, zeptoQuery } from "../../lib/engines";
import { shelfQuery, useShelves, type ShopProduct } from "../../lib/zepto";
import { perUnit, sized } from "../Zepto";
import { Back, Cross, Photo, Steps } from "./parts";
import { ProductTile } from "./shelf";
import { homeName, packsOf, shelfOf, type Shop, type Thing } from "./useShop";

/** What the page was opened from, when that is a thing on the list: its plus also says yes to the cook, or that it is finished. */
export interface From {
  t: Thing;
  onAdd: () => void;
  onSet: (n: number) => void;
}

export function ProductPage({ shop, p: first, from, onClose, onAll, onCart }: { shop: Shop; p: EditProduct; from?: From; onClose: () => void; onAll?: (q: string) => void; onCart?: () => void }) {
  const nav = useNavigate();
  const [seen, setSeen] = useState<EditProduct[]>([first]);
  const now = seen.at(-1)!;
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (top.current) top.current.scrollTop = 0;
  }, [seen.length]);

  const items = shop.catalog?.items ?? [];
  const id = (now.variantId === first.variantId ? from?.t.item_id : null) ?? itemOfProduct(now, items);
  const item = id ? (shop.items.get(id) ?? null) : null;
  const look = shelfOf(shop, id, now);
  const shelf = useQuery({ ...shelfQuery(shop.household, look), enabled: shop.linked && look.length >= 2 && Boolean(shop.catalog) }).data ?? [];
  // The shelf knows more than a line of the cart does: the price struck out, more photos, the words.
  const p: EditProduct = { ...now, ...shelf.find((x) => x.variantId === now.variantId) };
  const sold = p.inStock === false;
  const packs = otherPacks({ ...p, mrpPaise: p.mrpPaise ?? null, inStock: !sold, bought: false } as ShopProduct, shelf);
  const similar = similarProducts(p as ShopProduct, shelf, { item, bought: shop.isBought });

  // What Sorted's own dishes cook it with, as the pack this home would buy.
  const veg = shop.f.household.diet === "veg" || shop.f.household.diet === "jain";
  const dishes = (shop.catalog?.dishes ?? []).filter((d) => !veg || d.diet === "veg");
  const withIt = id ? cookedWith(id, dishes).flatMap((x) => (shop.items.has(x) ? [shop.thing({ item_id: x, name: shop.items.get(x)!.name })] : [])) : [];
  const shelves = useShelves(shop.household, withIt.map((t) => zeptoQuery(t.want)), "thing", shop.linked && shelf.length > 0);
  const goes = withIt.flatMap((t) => packsOf(t.want, shelves.of(zeptoQuery(t.want)) ?? [], shop.z, shop.bought).filter((x) => x.fits && x.inStock).slice(0, 1).map((x) => ({ x: { ...x, bought: shop.isBought(x) }, item: t.item_id })));

  const n = shop.cart.qty(p.variantId);
  const mine = from && now.variantId === first.variantId ? from : null;
  const add = () => (mine && !n ? mine.onAdd() : shop.cart.set({ ...p, bought: shop.isBought(p) }, n + 1));
  const set = (x: number) => (mine ? mine.onSet(x) : shop.cart.set(p, x));
  const off = p.mrpPaise && p.mrpPaise > p.pricePaise ? Math.round((1 - p.pricePaise / p.mrpPaise) * 100) : 0;
  const rating = typeof p.rating === "number" && p.rating > 0 && p.ratingCount !== 0 ? p.rating : null;
  const open = (x: EditProduct) => setSeen([...seen, x]);
  const strip = (title: string, list: { x: ShopProduct; item: string | null }[], all?: () => void) =>
    list.length > 0 && (
      <section aria-label={title}>
        <div className="g-shd">
          <h3>{title}</h3>
          {all && (
            <button className="tab-link" onClick={all}>
              See all
            </button>
          )}
        </div>
        <div className="g-side">
          {list.map(({ x, item }) => (
            <ProductTile key={x.variantId} shop={shop} p={x} item={item} onOpen={open} />
          ))}
        </div>
      </section>
    );
  return (
    <Sheet onClose={onClose}>
      <div className="g-sheet g-page" aria-label={p.name}>
        {seen.length > 1 && (
          <button className="g-ib back" onClick={() => setSeen(seen.slice(0, -1))} aria-label="Back to the product before">
            <Back />
          </button>
        )}
        <button className="g-ib out" onClick={onClose} aria-label="Close">
          <Cross />
        </button>
        <div className="g-sbody" ref={top}>
          <Pics key={p.variantId} p={p} dim={sold} item_id={id} shelf={item?.shelf} />
          <h2>{p.name}</h2>
          <p className="g-note">{[p.pack, perUnit(p)?.text].filter(Boolean).join(", ")}</p>
          {(rating !== null || shop.isBought(p)) && (
            <p className="g-note">
              {rating !== null && (
                <span aria-label={`Rated ${rating.toFixed(1)} out of 5 on Zepto`}>
                  ★ {rating.toFixed(1)} on Zepto{p.ratingCount ? ` (${countText(p.ratingCount)})` : ""}
                </span>
              )}{" "}
              {shop.isBought(p) && <span className="g-mine">You buy this</span>}
            </p>
          )}
          {packs.length > 1 && (
            <div className="g-kinds" role="group" aria-label="Pack size">
              {packs.map((x) => (
                <button key={x.variantId} className={x.variantId === p.variantId ? "on" : ""} aria-pressed={x.variantId === p.variantId} onClick={() => x.variantId !== p.variantId && setSeen([...seen.slice(0, -1), x])}>
                  {x.pack}
                  <small>{paiseText(x.pricePaise)}</small>
                </button>
              ))}
            </div>
          )}
          {strip("Similar", similar.map((x) => ({ x, item: id })), onAll && (() => onAll(look)))}
          {strip(`Goes with ${(item ? homeName(item.name) : "this").toLowerCase()}`, goes)}
          <div className="g-shd">
            <h3>About this product</h3>
          </div>
          {(p.info ?? []).map((r) => (
            <p key={r.label} className="g-fact">
              <b>{r.label}</b> {r.text}
            </p>
          ))}
          <p className="g-note">{p.info?.length ? "Price and stock from Zepto near you, right now." : "Zepto sent no more details for this one. The photo, pack and price are Zepto's own."}</p>
        </div>
        <div className="g-sfoot">
          {n > 0 ? (
            <>
              <Steps name={p.name} n={n} onSet={set} />
              <button className="g-big" onClick={() => (onCart ? onCart() : nav("/zepto"))}>
                View cart, {paiseText(shop.cart.total)}
              </button>
            </>
          ) : sold ? (
            <span className="g-t">
              <b>Out of stock</b>
              <span>{similar.length ? "Pick a similar one above" : "Zepto has none near you right now"}</span>
            </span>
          ) : (
            <>
              <span className="g-cost">
                <b>{paiseText(p.pricePaise)}</b>
                {off > 0 && (
                  <span>
                    <s>MRP {paiseText(p.mrpPaise!)}</s>
                  </span>
                )}
              </span>
              <button className="g-big" onClick={add}>
                Add to cart
              </button>
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** Its photos, side by side: a swipe shows the next. */
function Pics({ p, dim, item_id, shelf }: { p: EditProduct; dim: boolean; item_id: string | null; shelf?: string }) {
  const all = [...new Set([p.image, ...(p.images ?? [])].filter((x): x is string => Boolean(x)))];
  const [broken, setBroken] = useState<Record<string, true>>({});
  const pics = all.filter((u) => !broken[u]);
  const [at, setAt] = useState(0);
  return (
    <div className={`g-pics${dim ? " dim" : ""}`}>
      <div className="g-swipe" onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {pics.length ? (
          pics.map((u, i) => {
            const small = sized(u, 720);
            const src = broken[small] ? u : small;
            return (
              <span key={u}>
                <span className="g-dish">
                  <img src={src} alt={i ? "" : p.name} loading={i ? "lazy" : undefined} onError={() => setBroken((b) => ({ ...b, [src]: true }))} />
                </span>
              </span>
            );
          })
        ) : (
          <span>
            <span className="g-dish">
              <Photo big item_id={item_id} name={p.name} shelf={shelf} />
            </span>
          </span>
        )}
      </div>
      {pics.length > 1 && (
        <span className="g-dots" aria-label={`Photo ${at + 1} of ${pics.length}`}>
          {pics.map((u, i) => (
            <i key={u} className={i === at ? "on" : ""} />
          ))}
        </span>
      )}
    </div>
  );
}
