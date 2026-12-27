// Stocking up, inside the one Zepto cart and nowhere else. Under a food this home needs more of in a week,
// a small line while there is exactly one of it, and a plus that stands out. At the end of the same
// card, a few things the home uses every week that aren't in the cart: they count once plus is tapped.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCatalog, useKitchen } from "../lib/data";
import type { EditProduct, useCartEdits } from "../lib/cartEdits";
import { alsoStock, asUsualKind, kitchenKey, moreAWeek, paidThisWeek, paiseText, stockLine, zeptoQuery, type AlsoStock, type HomeFacts, type Wanted, type ZeptoFacts, type ZeptoLine } from "../lib/engines";
import { useFoodBudget } from "../lib/food";
import { shelfQuery, useShelves } from "../lib/zepto";
import { homeName, packLine, packsOf } from "./groceries/useShop";
import { Thumb } from "./Zepto";
import { Sign } from "../components/Sign";

const MOST = 3;

// Taken out of the cart: not suggested again for a week.
const OUT_DAYS = 7;
const outKey = (household: string) => `sorted.stock.out.${household}`;
function takenOut(household: string): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(outKey(household)) ?? "{}") as Record<string, number>;
    return Object.fromEntries(Object.entries(all).filter(([, at]) => Date.now() - at < OUT_DAYS * 86_400_000));
  } catch {
    return {};
  }
}
export function noteTakenOut(household: string, l: { item_id: string | null; wanted: string }): void {
  try {
    localStorage.setItem(outKey(household), JSON.stringify({ ...takenOut(household), [kitchenKey({ item_id: l.item_id, name: l.wanted })]: Date.now() }));
  } catch {
    /* a phone that can't remember may suggest it again */
  }
}

export interface Offer {
  thing: AlsoStock;
  p: EditProduct;
  want: Wanted;
}

export function useStockUp(f: HomeFacts, z: ZeptoFacts, cart: ReturnType<typeof useCartEdits>) {
  const household = f.household.id;
  const [now] = useState(() => new Date());
  const catalog = useCatalog().data;
  const kitchen = useKitchen(household);
  const past = useQuery(shelfQuery(household, ""));
  const budget = useFoodBudget(household);
  // Nothing is offered beyond what the week's food budget has left; before that is known, nothing is.
  const room = budget.isPending ? -1 : budget.data ? budget.data * 100 - paidThisWeek(z.orders, now) - cart.total : Infinity;

  const settled = Boolean(catalog && kitchen.data) && !past.isPending && !budget.isPending;
  const [first] = useState(() => new Set([...z.lines.map((l) => kitchenKey({ item_id: l.item_id, name: l.wanted })), ...cart.adding.map((e) => kitchenKey({ item_id: e.row?.itemId ?? null, name: e.wanted ?? e.p.name })), ...Object.keys(takenOut(household))]));
  const things = useMemo(() => {
    if (!settled) return [];
    const items = new Map(catalog!.items.map((i) => [i.id, i]));
    return alsoStock(kitchen.data!, f.household, f.list, first, now).map((thing) => {
      const item = items.get(thing.item_id);
      return { thing, want: asUsualKind({ item_id: thing.item_id, name: item?.name ?? thing.name, names: item?.names, price_per: item?.price_per }, z.usuals ?? {}, past.data ?? []) };
    });
  }, [settled, catalog, kitchen.data, past.data, f.household, f.list, z.usuals, first, now]);
  const shelves = useShelves(household, things.map((t) => zeptoQuery(t.want)), "thing", things.length > 0);

  // Chosen once, when every price is here, so nothing moves under a thumb.
  const [offers, setOffers] = useState<Offer[] | null>(null);
  if (!offers && settled && things.every((t) => shelves.of(zeptoQuery(t.want)) !== undefined)) {
    const bought = new Set((past.data ?? []).map((p) => p.variantId));
    let left = room;
    const pick: Offer[] = [];
    for (const { thing, want } of things) {
      const p = packsOf(want, shelves.of(zeptoQuery(want))!, z, bought).find((x) => x.fits);
      if (!p || p.pricePaise > left || pick.length >= MOST || cart.qty(p.variantId)) continue;
      left -= p.pricePaise;
      pick.push({ thing, want, p: { ...p, bought: bought.has(p.variantId) } });
    }
    setOffers(pick);
  }
  const shown = (offers ?? []).filter((o) => cart.qty(o.p.variantId) > 0 || o.p.pricePaise <= room);

  // What the cart holds now, with the taps Zepto hasn't confirmed yet.
  const inCart = [
    ...cart.lines,
    ...cart.adding.map((e) => ({ item_id: e.row?.itemId ?? null, wanted: e.wanted ?? e.p.name, product_name: e.p.name, pack: e.p.pack, quantity: e.n })),
  ];
  const more = kitchen.data ? moreAWeek(kitchen.data, inCart, now) : null;
  /** The small line for a food, while there is exactly one of it. */
  const lineFor = (l: { item_id: string | null; quantity: number; price_paise: number }): string | null => {
    const m = l.quantity === 1 && l.item_id && l.price_paise <= room ? more?.get(l.item_id) : undefined;
    return m ? stockLine(m, kitchen.data!.eaters) : null;
  };
  return { offers: shown, offered: new Set(shown.map((o) => o.p.variantId)), lineFor };
}

/** Opens and closes below the row, so the buttons stay under the thumb. */
export function StockLine({ text }: { text: string | null }) {
  const [last, setLast] = useState(text);
  if (text && text !== last) setLast(text);
  return (
    <div className={`zp-stock${text ? " on" : ""}`} aria-hidden={!text}>
      <p>{last}</p>
    </div>
  );
}

/** Minus, how many, plus. `short`: one more would do this home good, so the plus stands out. */
export function Qty({ name, n, short = false, onSet }: { name: string; n: number; short?: boolean; onSet: (n: number) => void }) {
  return (
    <span className="zp-qty" role="group" aria-label={`How many ${name}`}>
      {/* At 1, minus takes it out of the cart, as in any shopping app. */}
      <button onClick={() => onSet(n - 1)} aria-label={n <= 1 ? `Remove ${name}` : "One less"}>
        <Sign of="minus" />
      </button>
      <b>{n}</b>
      <button className={short ? "short" : undefined} disabled={n >= 20} onClick={() => onSet(n + 1)} aria-label="One more">
        <Sign of="plus" />
      </button>
    </span>
  );
}

export function AlsoStockUp({ household, offers, cart, lineFor, onOpen }: { household: string; offers: Offer[]; cart: ReturnType<typeof useCartEdits>; lineFor: (l: Pick<ZeptoLine, "item_id" | "quantity" | "price_paise">) => string | null; onOpen: (p: EditProduct) => void }) {
  if (!offers.length) return null;
  return (
    <div className="zp-also" role="region" aria-label="Stock up on these too">
      <b className="zp-also-head">Stock up on these too</b>
      {offers.map(({ thing, p, want }, i) => {
        const n = cart.qty(p.variantId);
        const name = homeName(thing.name);
        const line = lineFor({ item_id: thing.item_id, quantity: n, price_paise: p.pricePaise });
        const set = (to: number) => {
          if (to <= 0) noteTakenOut(household, { item_id: thing.item_id, wanted: want.name });
          cart.set(p, to, { row: { id: null, itemId: thing.item_id }, wanted: want.name });
        };
        return (
          <div key={p.variantId} className="zp-also-item">
            <div className="zp-also-row">
              <Thumb src={p.image} item={thing.item_id} n={i + 3} label={name} onOpen={() => onOpen(p)} />
              <span className="grow">
                <strong>{name}</strong>
                <br />
                <span className="zp-sub">{packLine(thing.item_id, p)}</span>
              </span>
              <span className="zp-also-end">
                <span className="zp-price">{paiseText(p.pricePaise * Math.max(n, 1))}</span>
                {n > 0 ? (
                  <Qty name={name} n={n} short={line !== null} onSet={set} />
                ) : (
                  <button className="zp-plus" onClick={() => set(1)} aria-label={`Add ${name}`}>
                    <Sign of="plus" size={20} />
                  </button>
                )}
              </span>
            </div>
            <StockLine text={line} />
          </div>
        );
      })}
    </div>
  );
}
