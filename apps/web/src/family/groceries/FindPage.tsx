// Search, or a whole list typed at once: "2 kg aloo, pyaaz, doodh, 1 dozen anda". Without Zepto the
// same box puts things on the shopping list. Groceries and the cart open the same search.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isTypedList, itemForWord, kindOf, kindOfProduct, kindsFor, nameWithKind, normalizeName, packFor, paiseText, TYPED_MOST, typedList, zeptoQuery, type TypedThing } from "../../lib/engines";
import { friendlyError } from "../../lib/supabase";
import { asQuery, heldProducts, shelfQuery, useShelves, type ShopProduct } from "../../lib/zepto";
import { Add, Back, Cross, Find, Photo } from "./parts";
import { ProductPage } from "./ProductPage";
import { CartBar, ProductLine, ProductTile } from "./shelf";
import { groupsOf, homeName, keyOf, packLine, packsOf, shelfOf, type Shop } from "./useShop";

const EXAMPLE = "2 kg aloo, pyaaz, doodh, 1 dozen anda";
const amountText = (t: TypedThing) => {
  const a = t.amount;
  const n = (v: number, big: string, small: string) => (v >= 1000 ? `${v / 1000} ${big}` : `${v} ${small}`);
  return a?.grams ? n(a.grams, "kg", "g") : a?.ml ? n(a.ml, "litre", "ml") : a?.count ? `${a.count} pieces` : t.packs > 1 ? `${t.packs} packs` : "";
};

/** What was typed, a moment after the typing stops. */
function useSettled(text: string, ms: number) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setSettled(text), ms);
    return () => clearTimeout(t);
  }, [text, ms]);
  return settled;
}

/** The part of the screen the keyboard leaves free, so "Add all" sits above it. */
function useAboveKeyboard() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const fit = () => {
      if (box.current) Object.assign(box.current.style, { height: `${v.height}px`, transform: `translateY(${v.offsetTop}px)` });
    };
    fit();
    v.addEventListener("resize", fit);
    v.addEventListener("scroll", fit);
    return () => {
      v.removeEventListener("resize", fit);
      v.removeEventListener("scroll", fit);
    };
  }, []);
  return box;
}

/** `start`: what to look for at once. `onCart`: opened from the cart, which is the page behind it. */
export function FindPage({ shop, start = "", onBack, onCart }: { shop: Shop; start?: string; onBack: () => void; onCart?: () => void }) {
  const [q, setQ] = useState(start);
  const [card, setCard] = useState<ShopProduct | null>(null);
  const bar = <CartBar shop={shop} onCart={onCart} />;
  const items = shop.catalog?.items ?? [];
  const typed = typedList(q, items);
  const many = isTypedList(typed);
  const box = useAboveKeyboard();
  return (
    <div className="g-over find" ref={box} role="region" aria-label="Search">
      <form
        className="g-bar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur(); // puts the keyboard away, so the results show
        }}
      >
        <button type="button" className="g-ib" onClick={onBack} aria-label="Back">
          <Back />
        </button>
        <label className="g-box">
          <Find />
          <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus={!start} placeholder="Search, or type a list" aria-label="Search, or type a whole list" autoComplete="off" enterKeyHint="search" />
          {q && (
            <button type="button" className="g-ib" onClick={() => setQ("")} aria-label="Clear">
              <Cross />
            </button>
          )}
        </label>
      </form>
      {asQuery(q).length < 2 ? <Nothing shop={shop} bar={bar} onOpen={setCard} onTry={() => setQ(EXAMPLE)} /> : many ? <Many shop={shop} text={q} things={typed} onDone={onBack} /> : shop.linked ? <Results shop={shop} q={q} bar={bar} onOpen={setCard} /> : <Names shop={shop} q={q} />}
      {card && <ProductPage key={card.variantId} shop={shop} p={card} onClose={() => setCard(null)} onAll={(to) => (setCard(null), setQ(to))} onCart={onCart} />}
    </div>
  );
}

function Nothing({ shop, bar, onTry, onOpen }: { shop: Shop; bar: ReactNode; onTry: () => void; onOpen: (p: ShopProduct) => void }) {
  const often = (shop.past ?? []).filter((p) => p.inStock).slice(0, 12);
  return (
    <>
      <div className="g-res">
        {often.length > 0 && (
          <>
            <p className="g-who">You buy these</p>
            <div className="g-wall">
              {often.map((p) => (
                <ProductTile key={p.variantId} shop={shop} p={p} onOpen={onOpen} />
              ))}
            </div>
          </>
        )}
        <button className="g-tip" onClick={onTry}>
          <b>Type a whole list at once</b>
          <span>Try: {EXAMPLE}</span>
        </button>
      </div>
      {bar}
    </>
  );
}

function Results({ shop, q, bar, onOpen }: { shop: Shop; q: string; bar: ReactNode; onOpen: (p: ShopProduct) => void }) {
  const qc = useQueryClient();
  const items = shop.catalog?.items ?? [];
  // "doodh" is asked for as milk; anything Sorted doesn't know goes to Zepto as typed.
  const id = itemForWord(q, items);
  const item = id ? shop.items.get(id)! : null;
  const base = item ? homeName(item.name) : "";
  const kinds = kindsFor(id);
  const said = item ? (kindOf({ item_id: id, name: q })?.key ?? "") : ""; // "chicken keema" opens on keema
  const [tapped, setTapped] = useState<{ q: string; key: string } | null>(null); // for these words only
  const key = tapped?.q === q ? tapped.key : said;
  const kind = kinds?.kinds.find((k) => k.key === key);
  const now = item ? (kind ? zeptoQuery({ item_id: id, name: nameWithKind(item.name, kind) }) : shelfOf(shop, id, item)) : asQuery(q);
  const term = useSettled(now, id ? 0 : 300);
  const shelf = useQuery({ ...shelfQuery(shop.household, term), enabled: term.length >= 2 });
  const waiting = term !== now || shelf.isPending;
  const all = waiting ? heldProducts(qc, shop.household, now) : (shelf.data ?? []);
  const found = kind ? all.filter((p) => kindOfProduct(id, p.name)?.key === kind.key) : all;
  const groups = groupsOf(shop, id, found, q);
  const title = (g: (typeof groups)[number]) => (g.what === "mine" ? "You buy this" : g.what === "brand" ? `More from ${g.brand ?? "brands you buy"}` : base ? `Other ${base.toLowerCase()}` : "Also on Zepto");
  return (
    <>
      <div className="g-res">
        {kinds && (
          <div className="g-kinds line" role="group" aria-label={kinds.ask}>
            {[{ key: "", label: "All" }, ...kinds.kinds].map((k) => (
              <button key={k.key} className={k.key === key ? "on" : ""} aria-pressed={k.key === key} onClick={() => setTapped({ q, key: k.key })}>
                {k.label}
              </button>
            ))}
          </div>
        )}
        {groups.map((g) => (
          <section key={g.what} aria-label={title(g)}>
            {groups.length + (g.what === "mine" ? 1 : 0) > 1 && <p className="g-who">{title(g)}</p>}
            {g.products.map((p) => (
              <ProductLine key={p.variantId} shop={shop} p={p} item={id} onOpen={onOpen} />
            ))}
          </section>
        ))}
        {waiting ? (
          <p className="g-note">{found.length ? "Looking for more on Zepto…" : "Looking on Zepto…"}</p>
        ) : shelf.error ? (
          <p className="g-note">{friendlyError(shelf.error)}</p>
        ) : (
          !found.length && <p className="g-note">Zepto has {kind ? `no ${nameWithKind(base, kind).toLowerCase()}` : `nothing called "${q.trim()}"`} right now.</p>
        )}
        {!waiting && !shelf.error && !found.length && <Keep shop={shop} x={{ item_id: id, name: base || q.trim() }} words="Keep it on the list to buy elsewhere" />}
      </div>
      {bar}
    </>
  );
}

/** Not on Zepto: it can still go on the shopping list. */
function Keep({ shop, x, words }: { shop: Shop; x: { item_id: string | null; name: string }; words: string }) {
  return shop.toBuy.has(keyOf(x)) ? (
    <span className="g-quiet">On your list</span>
  ) : (
    <button className="tab-link" onClick={() => void shop.addToList([x], `${x.name} is on your list`)}>
      {words}
    </button>
  );
}

/** Without Zepto: the names Sorted knows, and what was typed as it is. */
function Names({ shop, q }: { shop: Shop; q: string }) {
  const w = normalizeName(q);
  const starts = (names: string[]) => names.some((n) => normalizeName(n).startsWith(w));
  const hits = (shop.catalog?.items ?? []).filter((i) => [i.name, ...i.names].some((n) => ` ${normalizeName(n)}`.includes(` ${w}`)));
  const found = hits.sort((a, b) => Number(starts([b.name, ...b.names])) - Number(starts([a.name, ...a.names]))).slice(0, 8);
  const exact = itemForWord(q, shop.catalog?.items ?? []);
  const row = (x: { item_id: string | null; name: string }, label: string, sub?: string) => {
    const on = shop.toBuy.has(keyOf(x)) || shop.f.list.some((r) => !r.bought_at && r.name === x.name);
    return (
      <div className="g-row" key={x.name}>
        <span className="g-open">
          <span className="g-ph">
            <Photo item_id={x.item_id} shelf={x.item_id ? shop.items.get(x.item_id)?.shelf : null} />
          </span>
          <span className="g-t">
            <b>{label}</b>
            {(on || sub) && <span>{on ? "On your list" : sub}</span>}
          </span>
        </span>
        {!on && <Add name={label} onClick={() => void shop.addToList([x], `${label} is on your list`)} />}
      </div>
    );
  };
  return (
    <div className="g-res">
      {found.map((i) => row({ item_id: i.id, name: i.name }, homeName(i.name)))}
      {(exact ? kindsFor(exact)?.kinds ?? [] : []).map((k) => {
        const name = nameWithKind(shop.items.get(exact!)!.name, k);
        return row({ item_id: exact, name }, name);
      })}
      {!exact && row({ item_id: null, name: q.trim() }, q.trim(), "Add it as you typed it")}
    </div>
  );
}

function Many({ shop, text, things, onDone }: { shop: Shop; text: string; things: TypedThing[]; onDone: () => void }) {
  const ts = things.map((x) => shop.thing(x));
  // Zepto is asked once the typing rests, not for every half-typed word.
  const settled = useSettled(text, 450) === text;
  const shelves = useShelves(shop.household, ts.map((t) => zeptoQuery(t.want)), "thing", shop.linked && settled);
  const rows = ts.map((t, i) => {
    const shelf = shelves.of(zeptoQuery(t.want)) ?? shop.shelves.of(zeptoQuery(t.want));
    const hit = shelf && packFor(things[i]!, packsOf(t.want, shelf, shop.z, shop.bought).filter((p) => p.fits));
    return { t, x: things[i]!, hit, wait: shop.linked && !shelf && !shelves.failed };
  });
  const ok = rows.filter((r) => r.hit);
  const [adding, setAdding] = useState(false);
  // What was typed stays until it is saved: with no internet the page stays open.
  const add = async () => {
    setAdding(true);
    if (await save()) onDone();
    else setAdding(false);
  };
  const save = async (): Promise<boolean> => {
    if (!shop.linked) {
      // The amount goes with the name, for whoever is at the market: "Potato (2 kg)".
      const list = rows.map(({ t, x }) => ({ item_id: t.item_id, name: `${x.name.replace(/ \(.*\)$/, "")}${amountText(x) ? ` (${amountText(x)})` : ""}` }));
      // Already on the list: only a new amount changes it, in place of the old row.
      const old = (x: { item_id: string | null }) => (x.item_id ? shop.f.list.find((r) => !r.bought_at && r.item_id === x.item_id) : undefined);
      const fresh = list.filter((x, i) => !old(x) || (amountText(rows[i]!.x) && old(x)!.name.toLowerCase() !== x.name.toLowerCase()));
      if (!(await shop.addToList(fresh, undefined, fresh.flatMap((x) => old(x)?.id ?? [])))) return false;
      shop.show({ text: `${list.length} on your list` });
      return true;
    }
    const was = ok.map(({ t, hit }) => ({ t, p: hit!.p, n: hit!.n, before: shop.cart.qty(hit!.p.variantId) }));
    was.forEach(({ t, p, n, before }) => shop.put(t, p, Math.max(n, before)));
    await shop.cart.flush();
    // Why the others didn't is already on the screen, in Zepto's words.
    const went = was.filter(({ p }) => shop.cart.landed(p.variantId));
    if (went.length < was.length) return went.length > 0;
    shop.show({ text: `Added ${was.length === 1 ? "1 thing" : `${was.length} things`}`, action: { label: "Undo", run: () => was.forEach(({ p, before }) => shop.cart.set(p, before)) } });
    return true;
  };
  return (
    <>
      <div className="g-res">
        {rows.map(({ t, x, hit, wait }, i) => (
          <div className="g-row" key={i}>
            <span className="g-open">
              <span className="g-ph">
                <Photo image={hit?.p.image} item_id={t.item_id} shelf={t.shelf} />
              </span>
              <span className="g-t">
                <b>{t.name}</b>
                <span>{!shop.linked ? amountText(x) || (shop.toBuy.has(t.key) ? "Already on the list" : "") : wait ? "Finding the pack" : hit ? `${packLine(t.item_id, hit.p)}${hit.n > 1 ? `, ${hit.n} packs` : ""}` : "Not found on Zepto"}</span>
              </span>
              {hit ? <span className="g-price">{paiseText(hit.p.pricePaise * hit.n)}</span> : wait && <i className="g-wait" />}
            </span>
            {shop.linked && !hit && !wait && <Keep shop={shop} x={{ item_id: t.item_id, name: x.name }} words="Keep on list" />}
          </div>
        ))}
        {things.length === TYPED_MOST && <p className="g-note">That is {TYPED_MOST} things, the most for one go. Add these, then type the rest.</p>}
        {shelves.failed && <p className="g-note">{shelves.failed}</p>}
      </div>
      {(ok.length > 0 || !shop.linked) && (
        <div className="g-foot">
          <button className="g-big" disabled={adding || rows.some((r) => r.wait)} onClick={() => void add()}>
            {adding ? "Adding…" : shop.linked ? `Add ${ok.length === 1 ? "this" : `all ${ok.length}`}, ${paiseText(ok.reduce((s, r) => s + r.hit!.p.pricePaise * r.hit!.n, 0))}` : `Add ${rows.length === 1 ? "this" : `all ${rows.length}`} to the list`}
          </button>
        </div>
      )}
    </>
  );
}
