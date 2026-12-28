// Another pack, brand or kind of one thing, from Groceries and from the cart alike: what this home
// buys first, then the same brand, then the rest. Nothing changes until the button is tapped.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sheet } from "../../components/ui";
import type { EditProduct } from "../../lib/cartEdits";
import { kindsFor, nameWithKind, paiseText, usualKey, zeptoQuery } from "../../lib/engines";
import { friendlyError } from "../../lib/supabase";
import { shelfQuery } from "../../lib/zepto";
import { perUnit } from "../Zepto";
import { Photo, SheetHead } from "./parts";
import { groupsOf, kindOfWant, packsOf, type Shop, type Thing } from "./useShop";

const SHOWN = 6;

/** `now`: the pack it is, `n` of them in the cart. `onUse`: another one was picked, or this one is to be added. */
export function Choose({ shop, t, now, n, onUse, onHave, onClose }: { shop: Shop; t: Thing; now?: EditProduct; n: number; onUse: (p: EditProduct) => void; onHave?: () => void; onClose: () => void }) {
  const kinds = kindsFor(t.item_id);
  const [kind, setKind] = useState(kindOfWant(t, now) ?? null);
  const [every, setEvery] = useState(false);
  const base = t.want.name.split(",")[0]!;
  const want = kind ? { ...t.want, name: nameWithKind(base, kind) } : t.want;
  const shelf = useQuery(shelfQuery(shop.household, zeptoQuery(want)));
  const all = packsOf(want, shelf.data ?? [], shop.z, shop.bought).filter((p) => p.inStock);
  const fits = all.filter((p) => p.fits);
  // Nothing is quite it: the closest there is.
  const list: EditProduct[] = fits.length ? groupsOf(shop, t.item_id, fits.map((p) => ({ ...p, bought: shop.isBought(p) }))).flatMap((g) => g.products) : all.slice(0, 4);
  // The one it is now stays in sight.
  const ofKind = !now || !kind || kindOfWant(t, now)?.key === kind.key;
  const found = now && ofKind ? [now, ...list.filter((p) => p.variantId !== now.variantId)] : list;
  const shown = every ? found : found.slice(0, SHOWN);
  const [picked, setPicked] = useState<EditProduct | null>(null);
  const sel = found.find((p) => p.variantId === picked?.variantId) ?? found[0];

  // "Always buy this one", as the home chose it before.
  const usual = shop.z.usuals?.[usualKey(want)] ?? shop.z.usuals?.[usualKey({ item_id: t.item_id, name: base })] ?? null;
  const [flip, setFlip] = useState<boolean | null>(null); // the switch was tapped
  const always = flip ?? (sel !== undefined && usual === sel.variantId);
  const done = () => {
    if (sel && flip !== null && flip !== (usual === sel.variantId)) void shop.always(t, t.row?.name ?? base, sel, flip);
    if (sel && (!n || sel.variantId !== now?.variantId)) onUse(sel);
    onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <div className="g-sheet">
        <SheetHead title={fits.length || !shelf.data ? `${n ? "Change" : "Choose"} ${t.name.toLowerCase()}` : `${t.name} is not on Zepto now`} onClose={onClose} />
        <div className="g-sbody">
          {kinds && (
            <div className="g-kinds line" role="group" aria-label={kinds.ask}>
              {kinds.kinds.map((k) => (
                <button key={k.key} className={kind?.key === k.key ? "on" : ""} aria-pressed={kind?.key === k.key} onClick={() => (setKind(k), setPicked(null), setFlip(null))}>
                  {k.label}
                </button>
              ))}
            </div>
          )}
          {!fits.length && list.length > 0 && <p className="g-who">The closest thing Zepto has</p>}
          <div role="radiogroup" aria-label="Packs">
            {shown.map((p) => (
              <button key={p.variantId} className={`g-pick${p.variantId === sel?.variantId ? " on" : ""}`} role="radio" aria-checked={p.variantId === sel?.variantId} onClick={() => (setPicked(p), setFlip(null))}>
                <span className="g-dot" />
                <span className="g-ph">
                  <Photo real image={p.image} name={p.name} item_id={t.item_id} shelf={t.shelf} />
                </span>
                <span className="g-t">
                  <b>{p.name}</b>
                  <span>{[p.pack, perUnit(p)?.text].filter(Boolean).join(", ")}</span>
                  {shop.isBought(p) && <span className="g-mine">You buy this</span>}
                </span>
                <span className="g-price">{paiseText(p.pricePaise)}</span>
              </button>
            ))}
          </div>
          {shelf.isPending && <p className="g-note">Asking Zepto…</p>}
          {shelf.error && <p className="g-note">{friendlyError(shelf.error)}</p>}
          {shelf.data && !found.length && <p className="g-note">Zepto has nothing close to it near you right now.{t.row ? " It stays on your list." : ""}</p>}
          {found.length > shown.length && (
            <button className="tab-link" onClick={() => setEvery(true)}>
              Show {found.length - shown.length} more
            </button>
          )}
          {sel && fits.length > 0 && (
            <div className="g-row g-always">
              <span className="g-t">
                <b>Always buy this one</b>
                <span>Sorted picks it every time</span>
              </span>
              <button className={`zp-switch${always ? " on" : ""}`} role="switch" aria-checked={always} aria-label="Always buy this one" onClick={() => setFlip(!always)} />
            </div>
          )}
          {onHave && (
            <button className="tab-link g-have" onClick={() => (onClose(), onHave())}>
              We already have it
            </button>
          )}
        </div>
        <div className="g-sfoot">
          <button className="g-big" onClick={done}>
            {!sel ? "Close" : !n ? `Add to cart, ${paiseText(sel.pricePaise)}` : sel.variantId === now?.variantId ? "Keep this one" : `Use this, ${paiseText(sel.pricePaise * n)}`}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
