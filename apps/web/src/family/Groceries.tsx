// Groceries: the home's own shop, on Zepto's live shelf. Search anything or open an aisle, see every
// pack with its price, tap Add, and the cart at the bottom fills up. Zepto is connected first, in
// three steps. Looking never orders: nothing is bought until someone holds Pay on Zepto's bill.
//
// Zepto's connection has a search and nothing else, so an "aisle" is a search Sorted runs for you.
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ErrorNote, Top, useToast } from "../components/ui";
import { useFacts } from "../lib/data";
import { paiseText, type HomeFacts, type ZeptoFacts, type ZeptoLine, type ZeptoProduct } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { useZepto, zeptoTap } from "../lib/zepto";
import { FamilyNav } from "./common";
import { Address, Connect, IconSearch, Thumb, lineTotal, perUnit, useTap } from "./Zepto";
import "./zepto.css";

type ShopProduct = ZeptoProduct & { bought: boolean };

/** The aisles, and what Sorted types into Zepto's search for each. "" is what this home bought before. */
const AISLES: [label: string, query: string][] = [
  ["Buy again", ""],
  ["Vegetables", "fresh vegetables"],
  ["Fruits", "fresh fruits"],
  ["Milk & curd", "milk curd"],
  ["Atta & rice", "atta rice"],
  ["Dal", "dal"],
  ["Oil & ghee", "cooking oil ghee"],
  ["Masala", "masala"],
  ["Eggs", "eggs"],
  ["Bread", "bread"],
  ["Snacks", "snacks"],
  ["Cleaning", "cleaning"],
];
const plain = (name: string) => name.replace(/ \(.*\)$/, "");

export function Groceries() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const zq = useZepto(householdId);
  const z = zq.data;
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [changingAddress, setChangingAddress] = useState(false);
  if (!f || !z)
    return (
      <div className="page">
        {zq.error ? <div className="error">{friendlyError(zq.error)}</div> : null}
        <FamilyNav />
      </div>
    );
  return (
    <div className="page">
      <div className="zp">
        {!z.connected || z.needs_signin ? (
          <Connect f={f} z={z} failed={params.get("zepto") === "failed"} onBack={() => nav("/list")} onDone={() => setParams({}, { replace: true })} />
        ) : !z.has_address || changingAddress ? (
          <Address f={f} first={!z.has_address} onBack={() => (z.has_address ? setChangingAddress(false) : nav("/kitchen"))} onClose={() => setChangingAddress(false)} />
        ) : (
          <Shop f={f} z={z} onAddress={() => setChangingAddress(true)} />
        )}
      </div>
      <FamilyNav />
    </div>
  );
}

function Shop({ f, z, onAddress }: { f: HomeFacts; z: ZeptoFacts; onAddress: () => void }) {
  const household = f.household.id;
  const { tap, error } = useTap(household);
  const [typing, setTyping] = useState("");
  const [term, setTerm] = useState<{ label: string; q: string }>({ label: "Buy again", q: "" });
  const [changing, setChanging] = useState<string | null>(null); // the one product being added or changed
  const shelf = useQuery({
    queryKey: ["zepto-shop", household, term.q],
    staleTime: 120_000,
    queryFn: async () => {
      const r = await zeptoTap<{ products: ShopProduct[] }>(household, "shop", { q: term.q });
      if (!r.ok) throw new Error(r.error);
      return r.products;
    },
  });
  // A home that has bought nothing through Zepto yet starts in the vegetable aisle.
  useEffect(() => {
    if (term.q === "" && shelf.data && shelf.data.length === 0) setTerm({ label: AISLES[1]![0], q: AISLES[1]![1] });
  }, [term.q, shelf.data]);

  const inCart = new Map(z.lines.map((l) => [l.variant_id, l]));
  const covered = new Set(z.lines.map((l) => l.list_row));
  const toBuy = f.list.filter((r) => !r.bought_at && !covered.has(r.id));
  const fromCook = toBuy.filter((r) => r.source === "cook");
  const cook = fromCook[0]?.added_by ?? "Your cook";
  const toast = useToast();
  const addHers = () =>
    during("cook", async () => {
      const r = await tap<{ added: number; not_found: string[] }>("build", { rows: fromCook.map((x) => x.id) });
      if (!r) return;
      const miss = r.not_found.length ? ` Couldn't find: ${r.not_found.map(plain).join(", ")}.` : "";
      toast.show({ text: r.added ? `Added ${r.added} to your Zepto cart.${miss}` : `Nothing added.${miss}` });
    });
  const waiting = z.order?.status === "awaiting_payment" ? z.order : null;
  const total = lineTotal(z.lines);
  const count = z.lines.reduce((n, l) => n + l.quantity, 0);

  const search = () => {
    const q = typing.trim();
    if (q.length >= 2) setTerm({ label: q, q });
  };
  const during = async (id: string, run: () => Promise<unknown>) => {
    if (changing) return;
    setChanging(id);
    await run();
    setChanging(null);
  };
  const add = (p: ShopProduct) =>
    during(p.variantId, () => {
      const { bought: _b, ...product } = p;
      return tap("put", { product, quantity: 1, wanted: p.name });
    });
  const step = (l: ZeptoLine, by: number) => during(l.variant_id, () => (l.quantity + by < 1 ? tap("remove", { line: l.id }) : tap("qty", { line: l.id, quantity: l.quantity + by })));

  const products = shelf.data ?? [];
  return (
    <>
      <Top title="Groceries" />
      <span className="zp-sub" style={{ marginTop: -6 }}>
        Zepto's live prices, delivered in minutes to {z.address_label ?? "your Zepto address"}.{" "}
        <button className="zp-link" onClick={onAddress}>
          Change
        </button>
      </span>
      {waiting && (
        <Link className="zp-banner" to="/zepto" style={{ textDecoration: "none", color: "inherit" }}>
          <b>An order of {paiseText(waiting.total_paise)} is waiting for payment.</b> Tap to pay Zepto.
        </Link>
      )}
      <form
        className="zp-search big"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <IconSearch />
        <input placeholder="Search Zepto: milk, atta, Maggi…" value={typing} onChange={(e) => setTyping(e.target.value)} aria-label="Search Zepto" enterKeyHint="search" />
        {typing.trim().length >= 2 && <button className="zp-go">Search</button>}
      </form>
      <div className="zp-aisles" role="tablist" aria-label="Aisles">
        {AISLES.map(([label, q]) => (
          <button
            key={label}
            role="tab"
            aria-selected={term.q === q}
            className={`zp-chip${term.q === q ? " on" : ""}`}
            onClick={() => {
              setTyping("");
              setTerm({ label, q });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {fromCook.length > 0 && (
        <div className="zp-banner" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span>
            <b>
              {cook} added {fromCook.length === 1 ? "1 thing" : `${fromCook.length} things`} to buy.
            </b>{" "}
            {fromCook.map((r) => plain(r.name)).join(", ")}.
          </span>
          <button className="zp-add" style={{ alignSelf: "flex-start" }} disabled={changing !== null} onClick={addHers}>
            {changing === "cook" ? "Adding…" : "Add to Zepto cart"}
          </button>
        </div>
      )}
      {toBuy.length > 0 && (
        <div className="zp-card pad" style={{ gap: 10 }}>
          <span className="zp-lbl">On your shopping list · tap one to choose its pack</span>
          <div className="zp-chips">
            {toBuy.slice(0, 12).map((r) => (
              <button
                key={r.id}
                className={`zp-chip${term.q === plain(r.name).toLowerCase() ? " on" : ""}`}
                onClick={() => {
                  setTyping("");
                  setTerm({ label: plain(r.name), q: plain(r.name).toLowerCase() });
                }}
              >
                {plain(r.name)}
              </button>
            ))}
          </div>
        </div>
      )}
      <span className="zp-lbl" aria-live="polite">
        {shelf.isLoading ? `Asking Zepto for ${term.label.toLowerCase()}…` : term.q === "" ? "What you bought from Zepto before" : `${term.label} · ${products.length} on Zepto now`}
      </span>
      {shelf.error ? <div className="error">{friendlyError(shelf.error)}</div> : null}
      {shelf.isLoading && (
        <div className="zp-grid" aria-hidden="true">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="zp-prod ghost" />
          ))}
        </div>
      )}
      {!shelf.isLoading && !shelf.error && products.length === 0 && <div className="zp-card pad zp-sub">Zepto has nothing for "{term.label}" near you right now. Try another word or an aisle.</div>}
      <div className="zp-grid">
        {products.map((p, n) => {
          const line = inCart.get(p.variantId);
          const per = perUnit(p);
          const busy = changing === p.variantId;
          return (
            <div key={p.variantId} className={`zp-prod${busy ? " busy" : ""}${p.inStock ? "" : " out"}`}>
              <Thumb src={p.image} n={n} lg />
              <strong>{p.name}</strong>
              <span className="zp-sub">{[p.pack, per?.text].filter(Boolean).join(" · ")}</span>
              {p.bought && <span className="zp-badge">You buy this</span>}
              <div className="foot">
                <span className="zp-price">
                  {paiseText(p.pricePaise)}
                  {p.mrpPaise && p.mrpPaise > p.pricePaise ? <s>{paiseText(p.mrpPaise)}</s> : null}
                </span>
                {!p.inStock ? (
                  <span className="zp-sub">Out of stock</span>
                ) : line ? (
                  <span className="zp-qty" role="group" aria-label={`How many ${p.name}`}>
                    <button disabled={changing !== null} onClick={() => step(line, -1)} aria-label={line.quantity > 1 ? "One less" : `Remove ${p.name}`}>
                      −
                    </button>
                    <b>{line.quantity}</b>
                    <button disabled={changing !== null || line.quantity >= 20} onClick={() => step(line, 1)} aria-label="One more">
                      +
                    </button>
                  </span>
                ) : (
                  <button className="zp-add" disabled={changing !== null} onClick={() => add(p)} aria-label={`Add ${p.name}`}>
                    Add
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <ErrorNote error={error} />
      {z.lines.length > 0 ? (
        <Link className="zp-cartbar" to="/zepto">
          <span>
            <b>
              {count} item{count === 1 ? "" : "s"} · {paiseText(total)}
            </b>
            <br />
            <span>Nothing is ordered until you hold Pay</span>
          </span>
          <span className="go">View cart</span>
        </Link>
      ) : (
        <p className="zp-cap">Your cart is empty. Every evening at 7, Sorted also adds what tomorrow's food is short of.</p>
      )}
      {toast.node}
    </>
  );
}
