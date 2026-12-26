// On Zepto's bill, right under the fees. Just short of free delivery: one or two things the home needs
// soon, either of which would cover it. A small cart: how much of the bill is fees, and several needed
// things that cover the gap together. Nothing needed: that ordering more at once saves the fees. Zepto's
// new bill has the last word. Nothing shows when no fee would go with a bigger cart, and nothing is
// offered beyond what the week's food budget has left.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCatalog, useKitchen } from "../lib/data";
import type { EditProduct, ForRow } from "../lib/cartEdits";
import { asUsualKind, coversGap, feeHelp, fillGap, kitchenKey, neededSoon, paiseText, zeptoQuery, type HomeFacts, type ZeptoFacts, type ZeptoQuoteFacts } from "../lib/engines";
import { shelfQuery, useShelves } from "../lib/zepto";
import { homeName, packLine, packsOf } from "./groceries/useShop";
import { Thumb } from "./Zepto";

export interface Extra {
  p: EditProduct;
  row: ForRow;
  wanted: string;
  name: string;
}

interface Props {
  f: HomeFacts;
  z: ZeptoFacts;
  quote: ZeptoQuoteFacts;
  items: number; // what everything in the Zepto cart costs, in paise
  busy: boolean;
  adding: string[]; // products on their way into the cart
  room: number; // what the week's food budget has left after this bill, in paise
  refused: ReadonlySet<string>; // products Zepto just wouldn't take
  more: boolean; // something was already added from here
  /** `covers`: with these, delivery should be free by Sorted's reckoning. */
  onAdd: (xs: Extra[], covers: boolean) => void;
}

export function DeliveryHelp({ f, z, quote, items: goods, busy, adding, room, refused, more, onAdd }: Props) {
  const household = f.household.id;
  const [now] = useState(() => new Date());
  const help = feeHelp(quote, z.orders, now, goods);
  const on = help != null;
  const near = Boolean(help?.near);
  const catalog = useCatalog().data;
  const kitchen = useKitchen(household);
  const past = useQuery({ ...shelfQuery(household, ""), enabled: on });
  const settled = on && Boolean(catalog) && !kitchen.isPending && !past.isPending;
  const needed = useMemo(() => {
    if (!settled) return [];
    const items = new Map(catalog!.items.map((i) => [i.id, i]));
    const inCart = new Set(z.lines.map((l) => kitchenKey({ item_id: l.item_id, name: l.wanted })));
    // A big gap is filled with the week's needs, not only the next days'.
    return neededSoon(f.list, kitchen.data, now, inCart, near ? 8 : 12, near ? 3 : 7).map((n) => {
      const item = n.item_id ? items.get(n.item_id) : undefined;
      return { ...n, want: asUsualKind({ item_id: n.item_id, name: n.name, names: item?.names, price_per: item?.price_per }, z.usuals ?? {}, past.data ?? []) };
    });
  }, [settled, catalog, kitchen.data, past.data, f.list, z.lines, z.usuals, now, near]);
  const shelves = useShelves(household, needed.map((n) => zeptoQuery(n.want)), "thing", needed.length > 0);
  if (!help || !settled) return null;
  const bought = new Set((past.data ?? []).map((p) => p.variantId));
  const inZepto = new Set([...z.lines.map((l) => l.variant_id), ...(quote.others ?? []).map((o) => o.variantId)]);
  const priced = needed.flatMap((n) => {
    const p = packsOf(n.want, shelves.of(zeptoQuery(n.want)) ?? [], z, bought).find((x) => x.fits);
    return p && !inZepto.has(p.variantId) && !refused.has(p.variantId) ? [{ n, p, paise: p.pricePaise }] : [];
  });
  const extra = ({ n, p }: (typeof priced)[number]): Extra => ({ p: { ...p, bought: bought.has(p.variantId) }, row: { id: n.row, itemId: n.item_id }, wanted: n.want.name, name: homeName(n.name) });
  const ones = help.near ? priced.filter((x) => coversGap(x.paise, help.gap) && x.paise <= room).slice(0, 2) : [];
  const rows = (xs: typeof priced) =>
    xs.map((x, i) => {
      const name = homeName(x.n.name);
      return (
        <div key={x.p.variantId} className="zp-line" style={{ alignItems: "center" }}>
          <Thumb src={x.p.image} item={x.n.item_id} n={i + 3} label={name} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 14.5 }}>{name}</b>
            <br />
            <span className="zp-sub">{[packLine(x.n.item_id, x.p), x.n.why].filter(Boolean).join(" · ")}</span>
          </span>
          <b>{paiseText(x.paise)}</b>
          <button className="zp-add" disabled={busy} onClick={() => onAdd([extra(x)], x.paise >= help.gap)} aria-label={`Add ${name}`}>
            {adding.includes(x.p.variantId) ? "Adding…" : "Add"}
          </button>
        </div>
      );
    });
  const about = paiseText(Math.ceil(help.gap / 100) * 100);
  if (ones.length)
    return (
      <div className="zp-others" role="region" aria-label="Free delivery">
        <b style={{ fontSize: 15 }}>Add about {about} and delivery may be free</b>
        <span className="zp-sub">Things your home needs soon:</span>
        {rows(ones)}
      </div>
    );
  // Several together: not before every price is here, so the list doesn't change under a thumb.
  if (!shelves.failed && needed.some((n) => shelves.of(zeptoQuery(n.want)) === undefined)) return null;
  const { pick, covers } = fillGap(priced, help.gap, room);
  if (!covers && (!help.heavy || (more && !pick.length))) return null;
  const share = `${paiseText(help.fees)} of this ${paiseText(quote.total_paise)} is Zepto's fees`;
  return (
    <div className="zp-others" role="region" aria-label="Zepto's fees">
      <b style={{ fontSize: 15 }}>{share}</b>
      <span className="zp-sub">
        {covers
          ? `Add about ${about} more and ${help.ends === "small cart" ? "the small cart fee may go" : `delivery may be free${help.small ? ", and the small cart fee may go too" : ""}`}. Things your home needs soon:`
          : pick.length
            ? "Your home needs these soon too. In one order, you pay the fees once:"
            : `If this can wait, ordering more at once may save about ${paiseText(help.avoidable)}.`}
      </span>
      {rows(pick)}
      {pick.length > 1 && (
        <button className="zp-add" style={{ height: 46, borderRadius: 23 }} disabled={busy} onClick={() => onAdd(pick.map(extra), covers)}>
          {adding.length > 1 ? "Adding…" : `Add all ${pick.length} · ${paiseText(pick.reduce((s, x) => s + x.paise, 0))}`}
        </button>
      )}
    </div>
  );
}
