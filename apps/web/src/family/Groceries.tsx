// Groceries: what the cook asked for, the rest of the list, and what else may be finished, each with
// its picture and price from Zepto near this home. A plus puts it in the cart, and the bar at the
// bottom opens the cart. Aisles and search are for everything else. Looking never orders: nothing is
// bought until someone holds Pay on Zepto's bill.
//
// A home that isn't on Zepto uses the same page as its shopping list; prices come when it connects.
import { useState, useSyncExternalStore } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { RowLink, Sheet, Strip, StripDock, Top, useToast } from "../components/ui";
import { goBack } from "../lib/back";
import type { EditProduct } from "../lib/cartEdits";
import { useFacts } from "../lib/data";
import { paiseText, type HomeFacts, type ZeptoFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { useZepto } from "../lib/zepto";
import { Address, AllSet, Connect, DisconnectSheet, INVITE, keptSignIn, paidLately } from "./Zepto";
import { Aisle, AislePhoto } from "./groceries/Aisle";
import { Choose } from "./groceries/Choose";
import { FindPage } from "./groceries/FindPage";
import { ProductPage } from "./groceries/ProductPage";
import { Down, Find, Line, OffList, Photo, SheetHead, Tile, type ThingProps } from "./groceries/parts";
import { aislesFor, useShop, type Shop, type Thing } from "./groceries/useShop";
import "./shop.css";
import "./groceries.css";

export function Groceries() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const zq = useZepto(householdId);
  const z = zq.data;
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [justIn, setJustIn] = useState(false); // connecting Zepto right now: it ends on "You're all set"
  const back = () => goBack(nav, "/groceries");
  const failed = params.get("zepto") === "failed";
  if (!f || !z)
    return (
      <div className="page no-nav">
        <Top back="/more" />
        <header className="page-head">
          <h1 className="hl-big">Groceries</h1>
        </header>
        {zq.error ? <div className="error">{friendlyError(zq.error)}</div> : null}
      </div>
    );
  // Halfway through Zepto's sign-in, with its address still to paste: Groceries opens on that step again.
  const halfway = Boolean(keptSignIn(f.household.id)?.opened);
  const connecting = (failed || halfway || params.has("connect")) && (!z.connected || z.needs_signin);
  const first = z.connected && !z.needs_signin && !z.has_address;
  if (connecting || first || (params.has("address") && z.connected))
    return (
      <div className="page zp-purple zp-nonav">
        <div className="zp">
          {connecting ? (
            <Connect f={f} z={z} failed={failed} onBack={halfway ? () => goBack(nav, "/more") : back} onTry={() => setJustIn(true)} onDone={() => setParams({}, { replace: true })} />
          ) : (
            <Address f={f} first={first} onBack={() => (first ? goBack(nav, "/") : back())} onTry={first ? () => setJustIn(true) : undefined} onClose={() => (first ? setParams({}, { replace: true }) : back())} />
          )}
        </div>
      </div>
    );
  if (justIn && z.connected && !z.needs_signin)
    return (
      <div className="page zp-purple zp-nonav">
        <div className="zp">
          <AllSet z={z} onContinue={() => setJustIn(false)} />
        </div>
      </div>
    );
  return <Home key={z.address_label} f={f} z={z} />; // another address, another store: start afresh
}

/** Which page is open over this one, kept in the address so the phone's back closes it. */
function Home({ f, z }: { f: HomeFacts; z: ZeptoFacts }) {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const shop = useShop(f, z, toast.show);
  const [open, setOpen] = useState<Thing | null>(null); // whose packs are shown
  const [look, setLook] = useState<{ t: Thing; p: EditProduct; wall: boolean } | null>(null); // whose page is open
  const [account, setAccount] = useState(false);
  const [offer, setOffer] = useState(false);
  const online = useOnline();
  const aisle = params.get("aisle");
  const back = () => goBack(nav, "/groceries");
  const go = (to: Record<string, string>) => setParams(to);
  const covered = Boolean(aisle || params.has("find"));

  /** One thing, as a tile and as a line both need it. */
  const props = (t: Thing, wall = false): ThingProps => {
    const s = shop.seen(t);
    const { pick } = s;
    return {
      t,
      ...s,
      onTap: () => (wall ? shop.toggle(t) : s.n ? shop.setQty(t, 0) : shop.addAll([t])),
      onLook: pick.state === "ok" ? () => setLook({ t, p: pick.p, wall }) : undefined,
      onSet: (n) => (n || !wall ? shop.setQty(t, n) : shop.toggle(t)),
      onOpen: () => setOpen(t),
      onKeep: shop.isYes(t) ? undefined : () => void shop.approve([t]),
    };
  };
  const packs = open && shop.seen(open);

  return (
    <div className="page no-nav groc">
      <div className="g-under" {...(covered ? { inert: "" } : {})}>
        <Top
          back="/more"
          right={
            shop.linked && (
            <button className="date-chip g-addr" onClick={() => go({ address: "1" })} aria-label={`Delivering to ${z.address_label ?? "your Zepto address"}. Change`}>
              <span className="g-where">{z.address_label ?? "Address"}</span> <Down />
            </button>
            )
          }
        />
        <header className="page-head">
          <h1 className="hl-big">Groceries</h1>
        </header>
        <div className="g-find">
          <button className="g-box" onClick={() => go({ find: "" })}>
            <Find /> Search, or type a list
          </button>
        </div>
        {!online && <p className="g-warn">No internet right now. You can look around; adding waits until you are back online.</p>}
        {online && shop.linked && shop.shelves.failed && (
          <p className="g-warn">
            {shop.shelves.failed}{" "}
            <button className="tab-link" onClick={shop.shelves.retry}>
              Try again
            </button>
          </p>
        )}
        <List shop={shop} props={props} online={online} />
        <Wall shop={shop} props={(t) => props(t, true)} />
        {!f.cook && (
          <Link className="g-cook" to="/start-cook">
            <span className="g-t">
              <b>Have a cook?</b>
              <span>Add them, and what they ask for lands here</span>
            </span>
          </Link>
        )}
        {shop.linked && (
          <>
            <div className="tab-sec">
              <h2>Aisles</h2>
            </div>
            <div className="g-aisles">
              {aislesFor(f).map((a) => (
                <button key={a.key} onClick={() => go({ aisle: a.key })}>
                  <AislePhoto shop={shop} a={a} />
                  {a.name}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="g-more">
          <RowLink title="At home" sub="What you have, what's low, what ran out" to="/at-home" />
          <RowLink title="Shopping list" sub="Tick what you bought, or send it to someone" to="/list" />
          {z.connected ? <RowLink title="Your Zepto account" sub={z.needs_signin ? "Needs you to sign in again" : "Connected"} onClick={() => setAccount(true)} /> : INVITE && <RowLink title="Your Zepto account" sub="Not connected yet" onClick={() => setOffer(true)} />}
        </div>
      </div>

      {aisle && <Aisle shop={shop} at={aisle} onGo={(key) => setParams({ aisle: key }, { replace: true })} onBack={back} onFind={(q) => go({ aisle, find: q ?? "" })} />}
      {params.has("find") && <FindPage shop={shop} start={params.get("find")!} onBack={back} />}
      {open && packs && (
        <Choose
          shop={shop}
          t={open}
          now={packs.pick.state === "ok" ? packs.pick.p : undefined}
          n={packs.n}
          onUse={(p) => (packs.n ? shop.choose(open, p) : shop.add([{ t: open, p }]))}
          onHave={
            open.row && !packs.n
              ? () => {
                  shop.say(open, "have");
                  void shop.takeOff(open, "remove_from_list", `${open.name} taken off: you have it at home`);
                }
              : undefined
          }
          onClose={() => setOpen(null)}
        />
      )}
      {look && <ProductPage key={look.t.key} shop={shop} p={look.p} from={{ t: look.t, onAdd: () => props(look.t, look.wall).onTap(), onSet: props(look.t, look.wall).onSet }} onClose={() => setLook(null)} onAll={(q) => (setLook(null), go({ find: q }))} />}
      {account && <Account shop={shop} onClose={() => setAccount(false)} />}
      {offer && (
        <Sheet onClose={() => setOffer(false)}>
          <div className="g-sheet">
            <SheetHead title="See Zepto prices near you" onClose={() => setOffer(false)} />
            <div className="g-sbody">
              <p className="g-note">Connect your Zepto account once. You keep everything you picked, and nothing is ordered until you tap Pay.</p>
            </div>
            <div className="g-sfoot">
              <button className="g-big" onClick={() => nav("/groceries?connect=1")}>
                Connect Zepto
              </button>
            </div>
          </div>
        </Sheet>
      )}
      {toast.node}
      <StripDock strip={cartStrip(shop, () => (toast.show(null), setOffer(true)))} />
    </div>
  );
}

const online = () => navigator.onLine;
const watch = (f: () => void) => {
  window.addEventListener("online", f);
  window.addEventListener("offline", f);
  return () => {
    window.removeEventListener("online", f);
    window.removeEventListener("offline", f);
  };
};
const useOnline = () => useSyncExternalStore(watch, online);

const dropFromList = (shop: Shop, t: Thing) => void shop.takeOff(t, "remove_from_list", `${t.name} taken off the list`);

const FEW = 6; // rows of a long list shown before "See all"

/** What the cook asked for, then the rest of the list, in the one tinted block of the page. */
function List({ shop, props, online }: { shop: Shop; props: (t: Thing) => ThingProps; online: boolean }) {
  const { asks, list, linked } = shop;
  const [unfold, setUnfold] = useState(false);
  const [all, setAll] = useState(false);
  const things = [...asks, ...list];
  if (!things.length) return null;
  const seen = things.map((t) => ({ t, ...shop.seen(t) }));
  const cook = shop.f.cook?.name ?? asks[0]?.row?.added_by ?? "Your cook";

  // Everything Zepto has of it is in the cart: one line, so the rest of the page moves up.
  const inCart = seen.filter((s) => s.n);
  if (linked && inCart.length && !unfold && seen.every((s) => s.n || s.pick.state === "none"))
    return (
      <>
        <button className="g-fold" aria-expanded="false" onClick={() => setUnfold(true)}>
          <Stack things={inCart.slice(0, 3)} />
          <span className="g-t">
            <b>{list.length ? "Your list is in the cart" : `What ${cook} asked for is in the cart`}</b>
            <span>Tap to see {inCart.length === 1 ? "it" : "them"}</span>
          </span>
          <Down />
        </button>
        {seen.filter((s) => !s.n).map((s) => <Line key={s.t.row!.id} {...props(s.t)} onNo={() => dropFromList(shop, s.t)} />)}
      </>
    );

  const left = seen.filter((s) => !s.n && s.pick.state !== "none");
  const ready = left.every((s) => s.pick.state === "ok");
  const sum = left.reduce((x, s) => x + (s.pick.state === "ok" ? s.pick.p.pricePaise : 0), 0);
  const waiting = asks.filter((t) => !shop.isYes(t));
  const many = (word: string, n: number) => (n > 1 ? `${word} all ${n}` : word);
  const shown = all || list.length <= FEW + 2 ? list : list.slice(0, FEW);
  return (
    <section className="tray g-tray">
      <div className="g-trh">
        <h2>{asks.length ? `${cook} asked for ${asks.length}` : "Your list"}</h2>
        {linked
          ? left.length > 0 && (
              <button className="tray-btn go" disabled={!ready || !online} onClick={() => shop.addAll(left.map((s) => s.t))}>
                {many("Add", left.length)}
                {ready && `, ${paiseText(sum)}`}
              </button>
            )
          : waiting.length > 0 && (
              <button className="tray-btn go" onClick={() => void shop.approve(waiting)}>
                {many("Approve", waiting.length)}
              </button>
            )}
      </div>
      {linked && asks.map((t) => <Line key={t.row!.id} {...props(t)} onNo={() => dropFromList(shop, t)} />)}
      {!linked && asks.length > 0 && (
        <div className="g-wall">
          {asks.map((t) => {
            const p = props(t);
            const no = () => dropFromList(shop, t);
            return <Tile key={t.row!.id} {...p} on={shop.isYes(t)} onTap={() => (shop.isYes(t) ? no() : void shop.approve([t]))} onNo={shop.isYes(t) ? undefined : no} />;
          })}
        </div>
      )}
      {asks.length > 0 && list.length > 0 && <p className="g-who">Also on your list</p>}
      {shown.map((t) => (linked ? <Line key={t.row!.id} {...props(t)} onNo={() => dropFromList(shop, t)} /> : <ToBuy key={t.row!.id} shop={shop} t={t} />))}
      {shown.length < list.length && (
        <button className="tab-link" onClick={() => setAll(true)}>
          See all {list.length}
        </button>
      )}
    </section>
  );
}

/** A row of the list for a home without Zepto: someone ticks it at the shop. */
function ToBuy({ shop, t }: { shop: Shop; t: Thing }) {
  const amount = /\((\d[^)]*)\)$/.exec(t.row!.name)?.[1];
  return (
    <div className="g-row">
      <span className="g-open">
        <span className="g-ph">
          <Photo item_id={t.item_id} shelf={t.shelf} />
        </span>
        <span className="g-t">
          <b>{t.name}</b>
          {amount && <span>{amount}</span>}
        </span>
      </span>
      <button className="tab-link" onClick={() => void shop.takeOff(t, "mark_bought", `${t.name} bought`)}>
        Bought
      </button>
      <OffList name={t.name} onClick={() => dropFromList(shop, t)} />
    </div>
  );
}

/** The foods this home most likely runs out of. A tap says it is finished; another takes that back. */
function Wall({ shop, props }: { shop: Shop; props: (t: Thing) => ThingProps }) {
  const { wall, finished } = shop;
  if (wall && !finished.length) return null;
  return (
    <>
      <div className="tab-sec">
        <h2>{!wall || !wall.empty ? "What else is finished?" : "What's finished at home?"}</h2>
      </div>
      {wall?.first && <p className="g-note g-first">{shop.linked ? "Tap the plus." : "Tap it."} That is your first list.</p>}
      <div className="g-wall">
        {!wall && [0, 1, 2, 3, 4, 5].map((n) => <div key={n} className="g-tile ghost"><span className="g-pic" /><b>&nbsp;</b><span className="g-pack still">&nbsp;</span></div>)}
        {finished.map((t) => {
          const p = props(t);
          return <Tile key={t.key} {...p} on={p.pick.state === "ok" ? undefined : shop.isOut(t)} />;
        })}
      </div>
    </>
  );
}

const Stack = ({ things }: { things: { t?: Thing; image?: string | null; pick?: ThingProps["pick"] }[] }) => (
  <span className="g-stack">
    {things.map((x, i) => (
      <span key={i} className="g-ph">
        <Photo image={x.pick?.state === "ok" ? x.pick.p.image : x.image} item_id={x.t?.item_id} shelf={x.t?.shelf} />
      </span>
    ))}
  </span>
);

/** The bar at the bottom: the cart, an order to pay, or the way to prices. None when there is nothing to do. */
function cartStrip(shop: Shop, onPrices: () => void) {
  const { z, cart, linked } = shop;
  const pill = (to: string, words: string) => (
    <Link className="strip-pill" to={to}>
      {words}
    </Link>
  );
  const things = (n: number) => `${n} item${n === 1 ? "" : "s"}`;
  const waiting = z.order?.status === "awaiting_payment" ? z.order : null;
  if (z.connected && z.needs_signin) return <Strip title="Zepto needs you to sign in again" act={pill("/groceries?connect=1", "Sign in")} />;
  if (linked && cart.count) {
    const kinds = cart.lines.length + cart.adding.length; // different things, as the cart and the bill count them
    const pics = [...cart.lines.map((l) => ({ image: l.image, item: l.item_id })), ...cart.adding.map((e) => ({ image: e.p.image, item: e.row?.itemId ?? null }))];
    const auto = cart.lines.filter((l) => l.added_by === "Sorted").length;
    return (
      <Strip
        kicker={waiting && <Link to="/zepto?order=waiting">Pay Zepto {paiseText(waiting.total_paise)} for your last order</Link>}
        title={
          <span className="g-dk">
            <Stack things={pics.slice(-3).map((p) => ({ image: p.image, t: { item_id: p.item, shelf: null } as Thing }))} />
            <span>
              {things(kinds)}, {paiseText(cart.total)}
              <small>{auto ? `Sorted added ${auto} of them` : "Not ordered yet"}</small>
            </span>
          </span>
        }
        act={pill("/zepto", "View cart")}
      />
    );
  }
  if (waiting) return <Strip title={`${paiseText(waiting.total_paise)} waiting to be paid`} sub="Pay it, or add more to it" act={pill("/zepto", "View cart")} />;
  const paid = paidLately(z.order);
  if (linked && paid) return <Strip title={`Paid ${paiseText(paid.total_paise)}`} sub="Zepto is on the way" act={pill("/zepto", "See order")} />;
  if (!z.connected && INVITE && shop.toBuy.size)
    return (
      <Strip
        title={things(shop.toBuy.size)}
        sub="Prices come next"
        act={
          <button className="strip-pill" onClick={onPrices}>
            See prices
          </button>
        }
      />
    );
  return null;
}

function Account({ shop, onClose }: { shop: Shop; onClose: () => void }) {
  const { z } = shop;
  const nav = useNavigate();
  const [off, setOff] = useState(false);
  if (off) return <DisconnectSheet household={shop.household} onClose={() => setOff(false)} onDone={onClose} />;
  return (
    <Sheet onClose={onClose}>
      <div className="g-sheet">
        <SheetHead title="Your Zepto account" onClose={onClose} />
        <div className="g-sbody">
          <div className="g-row">
            <span className="g-t">
              <b>{z.needs_signin ? "Needs you to sign in again" : "Connected"}</b>
              <span className="wrap">Orders are paid by you, straight to Zepto</span>
            </span>
            {z.needs_signin && (
              <button className="tab-link" onClick={() => nav("/groceries?connect=1")}>
                Sign in
              </button>
            )}
          </div>
          {!z.needs_signin && <RowLink title="Delivery address" sub={z.address_label ?? "Pick one"} onClick={() => nav("/groceries?address=1")} />}
          <p className="g-note">One Zepto account works for one home. Orders you place in the Zepto app itself don't show here.</p>
        </div>
        <div className="g-sfoot">
          <button className="g-big ghost" onClick={() => setOff(true)}>
            Disconnect Zepto
          </button>
        </div>
      </div>
    </Sheet>
  );
}
