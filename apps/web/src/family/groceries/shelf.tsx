// Zepto's own products, wherever they are looked at: a tile for a shelf, a line for a search, and the
// cart that stays in sight under both.
import { Link } from "react-router-dom";
import type { EditProduct } from "../../lib/cartEdits";
import { paiseText } from "../../lib/engines";
import type { ShopProduct } from "../../lib/zepto";
import { perUnit } from "../Zepto";
import { Add, Photo, Steps } from "./parts";
import type { Shop } from "./useShop";

/** The plus, or how many are in the cart. Nothing when it is sold out. */
export function Count({ shop, p }: { shop: Shop; p: EditProduct & { inStock?: boolean } }) {
  const n = shop.cart.qty(p.variantId);
  if (n) return <Steps name={p.name} n={n} onSet={(x) => shop.cart.set(p, x)} />;
  return p.inStock === false ? null : <Add name={p.name} onClick={() => shop.cart.set({ ...p, bought: shop.isBought(p) }, 1)} />;
}

export function ProductTile({ shop, p, item, shelf, onOpen }: { shop: Shop; p: ShopProduct; item?: string | null; shelf?: string; onOpen: (p: ShopProduct) => void }) {
  return (
    <div className={`g-tile${p.inStock ? "" : " out"}${shop.cart.qty(p.variantId) ? " on" : ""}`}>
      <button className="g-pic" onClick={() => onOpen(p)} aria-label={`${p.name}: photo and details`}>
        <Photo real big image={p.image} item_id={item} name={p.name} shelf={shelf} />
      </button>
      <span className="g-ctl">
        <Count shop={shop} p={p} />
      </span>
      <b className="two">{p.name}</b>
      <span className="g-quiet">{p.inStock ? p.pack : "Out of stock"}</span>
      <span className="g-price">{paiseText(p.pricePaise)}</span>
    </div>
  );
}

export function ProductLine({ shop, p, item, onOpen }: { shop: Shop; p: ShopProduct; item?: string | null; onOpen: (p: ShopProduct) => void }) {
  return (
    <div className="g-row g-prod">
      <button className="g-open" onClick={() => onOpen(p)} aria-label={`${p.name}: photo and details`}>
        <span className={`g-ph${p.inStock ? "" : " dim"}`}>
          <Photo real image={p.image} item_id={item} name={p.name} />
        </span>
        <span className="g-t">
          <b>{p.name}</b>
          <span>{[p.pack, p.inStock ? perUnit(p)?.text : "out of stock"].filter(Boolean).join(", ")}</span>
          <span className="g-price">{paiseText(p.pricePaise)}</span>
        </span>
      </button>
      {p.inStock ? (
        <Count shop={shop} p={p} />
      ) : (
        <button className="tab-link" onClick={() => onOpen(p)} aria-label={`See similar to ${p.name}`}>
          See similar
        </button>
      )}
    </div>
  );
}

/** What is in the cart so far, under a search. `onCart`: the cart is the page behind this one. */
export function CartBar({ shop, onCart }: { shop: Shop; onCart?: () => void }) {
  const { cart } = shop;
  const kinds = cart.lines.length + cart.adding.length;
  if (!shop.linked || !kinds) return null;
  const pics = [...cart.lines.map((l) => ({ id: l.variant_id, image: l.image, item: l.item_id })), ...cart.adding.map((e) => ({ id: e.p.variantId, image: e.p.image, item: e.row?.itemId }))].slice(-2);
  return (
    <div className="g-cartbar" role="region" aria-label="Your cart">
      <span className="g-stack">
        {pics.map((x) => (
          <span key={x.id} className="g-ph">
            <Photo image={x.image} item_id={x.item} />
          </span>
        ))}
      </span>
      <span className="g-t">
        <b>
          {kinds} item{kinds === 1 ? "" : "s"}, {paiseText(cart.total)}
        </b>
        <span>Not ordered yet</span>
      </span>
      {onCart ? (
        <button className="strip-pill" onClick={onCart}>
          View cart
        </button>
      ) : (
        <Link className="strip-pill" to="/zepto">
          View cart
        </Link>
      )}
    </div>
  );
}
