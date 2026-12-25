// On Zepto's bill, right under the delivery fee: when the cart is only just short of free delivery,
// one or two things the home needs soon that would cover it. One tap adds one and brings Zepto's new
// bill, which has the last word. Nothing shows when there is no fee, the gap is big, or nothing is needed.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCatalog, useKitchen } from "../lib/data";
import type { EditProduct, ForRow } from "../lib/cartEdits";
import { asUsualKind, coversGap, deliveryGap, kitchenKey, neededSoon, paiseText, zeptoQuery, type HomeFacts, type ZeptoFacts, type ZeptoQuoteFacts } from "../lib/engines";
import { shelfQuery, useShelves } from "../lib/zepto";
import { homeName, packLine, packsOf } from "./groceries/useShop";
import { Thumb } from "./Zepto";

export interface Extra {
  p: EditProduct;
  row: ForRow;
  wanted: string;
  name: string;
}

export function DeliveryHelp({ f, z, quote, busy, adding, onAdd }: { f: HomeFacts; z: ZeptoFacts; quote: ZeptoQuoteFacts; busy: boolean; adding: string | null; onAdd: (x: Extra) => void }) {
  const household = f.household.id;
  const [now] = useState(() => new Date());
  const gap = deliveryGap(quote, z.orders, now);
  const catalog = useCatalog().data;
  const kitchen = useKitchen(household);
  const past = useQuery({ ...shelfQuery(household, ""), enabled: gap != null });
  const settled = gap != null && Boolean(catalog) && !kitchen.isPending && !past.isPending;
  const needed = useMemo(() => {
    if (!settled) return [];
    const items = new Map(catalog!.items.map((i) => [i.id, i]));
    const inCart = new Set(z.lines.map((l) => kitchenKey({ item_id: l.item_id, name: l.wanted })));
    return neededSoon(f.list, kitchen.data, now, inCart).map((n) => {
      const item = n.item_id ? items.get(n.item_id) : undefined;
      return { ...n, want: asUsualKind({ item_id: n.item_id, name: n.name, names: item?.names, price_per: item?.price_per }, z.usuals ?? {}, past.data ?? []) };
    });
  }, [settled, catalog, kitchen.data, past.data, f.list, z.lines, z.usuals, now]);
  const shelves = useShelves(household, needed.map((n) => zeptoQuery(n.want)), "thing", needed.length > 0);
  if (gap == null) return null;
  const bought = new Set((past.data ?? []).map((p) => p.variantId));
  const others = new Set([...z.lines.map((l) => l.variant_id), ...(quote.others ?? []).map((o) => o.variantId)]);
  const offers = needed
    .flatMap((n) => {
      const p = packsOf(n.want, shelves.of(zeptoQuery(n.want)) ?? [], z, bought).find((x) => x.fits);
      return p && !others.has(p.variantId) && coversGap(p.pricePaise, gap) ? [{ n, p }] : [];
    })
    .slice(0, 2);
  if (!offers.length) return null;
  return (
    <div className="zp-others" role="region" aria-label="Free delivery">
      <b style={{ fontSize: 15 }}>Add about {paiseText(Math.ceil(gap / 100) * 100)} and delivery may be free</b>
      <span className="zp-sub">Things your home needs soon:</span>
      {offers.map(({ n, p }, i) => {
        const name = homeName(n.name);
        return (
          <div key={p.variantId} className="zp-line" style={{ alignItems: "center" }}>
            <Thumb src={p.image} n={i + 3} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 14.5 }}>{name}</b>
              <br />
              <span className="zp-sub">{[packLine(n.item_id, p), n.why].filter(Boolean).join(" · ")}</span>
            </span>
            <b>{paiseText(p.pricePaise)}</b>
            <button className="zp-add" disabled={busy} onClick={() => onAdd({ p: { ...p, bought: bought.has(p.variantId) }, row: { id: n.row, itemId: n.item_id }, wanted: n.want.name, name })} aria-label={`Add ${name}`}>
              {adding === p.variantId ? "Adding…" : "Add"}
            </button>
          </div>
        );
      })}
    </div>
  );
}
