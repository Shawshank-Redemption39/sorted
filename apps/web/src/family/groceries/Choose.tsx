// Another pack or kind of one thing: every one Zepto has near this home, the one Sorted would buy first.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sheet } from "../../components/ui";
import { kindsFor, nameWithKind, paiseText, zeptoQuery } from "../../lib/engines";
import { friendlyError } from "../../lib/supabase";
import { shelfQuery } from "../../lib/zepto";
import { perUnit } from "../Zepto";
import { Photo, SheetHead, Steps } from "./parts";
import { kindOfWant, packsOf, type Shop, type Thing } from "./useShop";

const SHOWN = 6;

export function Choose({ shop, t, onClose }: { shop: Shop; t: Thing; onClose: () => void }) {
  const { pick, n } = shop.seen(t);
  const now = pick.state === "ok" ? pick.p : undefined;
  const kinds = kindsFor(t.item_id);
  const [kind, setKind] = useState(kindOfWant(t, now) ?? null);
  const [every, setEvery] = useState(false);
  const want = kind ? { ...t.want, name: nameWithKind(t.want.name.split(",")[0]!, kind) } : t.want;
  const shelf = useQuery(shelfQuery(shop.household, zeptoQuery(want)));
  const all = packsOf(want, shelf.data ?? [], shop.z, shop.bought).filter((p) => p.inStock);
  const fits = all.filter((p) => p.fits);
  const list = fits.length ? fits : all.slice(0, 4); // nothing is quite it: the closest there is
  // The one in the cart, or picked before, stays in sight.
  const found = now && !kind && !list.some((p) => p.variantId === now.variantId) ? [now, ...list] : list;
  const shown = every ? found : found.slice(0, SHOWN);
  const sel = found.find((p) => p.variantId === now?.variantId) ?? (n ? now : found[0]);
  return (
    <Sheet onClose={onClose}>
      <div className="g-sheet">
        <SheetHead title={fits.length || !shelf.data ? t.name : `${t.name} is not on Zepto now`} onClose={onClose} />
        <div className="g-sbody">
          {kinds && (
            <>
              <p className="g-who">{kinds.ask}</p>
              <div className="g-kinds">
                {kinds.kinds.map((k) => (
                  <button key={k.key} className={kind?.key === k.key ? "on" : ""} aria-pressed={kind?.key === k.key} onClick={() => setKind(k)}>
                    {k.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {!fits.length && list.length > 0 && <p className="g-who">The closest thing Zepto has</p>}
          {shelf.isPending && <p className="g-note">Asking Zepto…</p>}
          {shelf.error && <p className="g-note">{friendlyError(shelf.error)}</p>}
          {shelf.data && !found.length && <p className="g-note">Zepto has nothing close to it near you right now. It stays on your list.</p>}
          <div role="radiogroup" aria-label="Packs">
            {shown.map((p) => (
              <button key={p.variantId} className={`g-pick${p.variantId === sel?.variantId ? " on" : ""}`} role="radio" aria-checked={p.variantId === sel?.variantId} onClick={() => shop.choose(t, p)}>
                <span className="g-dot" />
                <span className="g-ph">
                  <Photo image={p.image} item_id={t.item_id} shelf={t.shelf} />
                </span>
                <span className="g-t">
                  <b>{p.name}</b>
                  <span>{[p.pack, perUnit(p)?.text, shop.bought.has(p.variantId) && "you buy this"].filter(Boolean).join(", ")}</span>
                </span>
                <span className="g-price">{paiseText(p.pricePaise)}</span>
              </button>
            ))}
          </div>
          {found.length > shown.length && (
            <button className="tab-link" onClick={() => setEvery(true)}>
              Show {found.length - shown.length} more
            </button>
          )}
          {t.row && !n && (
            <button
              className="tab-link g-have"
              onClick={() => {
                onClose();
                shop.say(t, "have");
                void shop.takeOff(t, "remove_from_list", `${t.name} taken off: you have it at home`);
              }}
            >
              We already have it
            </button>
          )}
        </div>
        <div className="g-sfoot">
          {n && now ? (
            <>
              <Steps name={t.name} n={n} onSet={(x) => shop.setQty(t, x)} />
              <button className="g-big" onClick={onClose}>
                Done
              </button>
            </>
          ) : sel ? (
            <button
              className="g-big"
              onClick={() => {
                shop.put(t, sel, 1);
                void shop.approve([t]);
                onClose();
              }}
            >
              Add to cart, {paiseText(sel.pricePaise)}
            </button>
          ) : (
            <button className="g-big" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
