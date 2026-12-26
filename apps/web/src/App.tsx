import { lazy, Suspense, useEffect, type ComponentType } from "react";
import { useIsRestoring } from "@tanstack/react-query";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Flash } from "./components/Flash";
import { Spinner } from "./components/ui";
import { CreateHome, JoinHome, Waiting, Welcome } from "./family/Welcome";
import { Setup } from "./family/Setup";
import { StartCook, Tour } from "./family/Tour";
import { Home } from "./family/Home";
import { Find } from "./family/Find";
import { More } from "./family/More";
import { Order } from "./family/Order";
import { Pick, PickStart } from "./family/Pick";
import { CheckDay } from "./family/CheckDay";
import { Tomorrow, TomorrowNeeds } from "./family/Tomorrow";
import { EditCook, Settings } from "./family/Settings";
import { Week } from "./family/Week";
import { HoldForFeedback } from "./family/Feedback";
import { useCatalog } from "./lib/data";
import { useFacts } from "./lib/data";
import { watchFood } from "./lib/motion";
import { useSession } from "./lib/session";
import { isConfigured } from "./lib/supabase";
import { isCookLoginLink, useCookFacts } from "./cook/data";

// The biggest parts that most opens don't need: the cook's side, and Zepto's screens (Groceries,
// House and Money share Zepto's code). They load on their own, and are fetched quietly right
// after the first screen shows (and kept by the app's offline copy), so a tap never waits on them.
const loadCook = () => import("./cook/CookSide");
const loadZepto = () => import("./family/Zepto");
const loadGroceries = () => import("./family/Groceries");
const loadAtHome = () => import("./family/AtHome");
const loadMoney = () => import("./family/Money");
const loadList = () => import("./family/List");
const loadHouse = () => import("./family/House");
const loadDish = () => import("./family/Dish");

const RELOADED = "sorted-reloaded-at";

/** One of those parts. A tab left open across an update can ask for a file that is gone: it opens the new
 *  version by loading the page again, once. If that didn't help (no internet), it says so instead of going blank. */
function part<M>(load: () => Promise<M>, pick: (m: M) => ComponentType) {
  return lazy<ComponentType>(() =>
    load().then(
      (m) => ({ default: pick(m) }),
      () => {
        if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(RELOADED)) < 60_000) return { default: CouldNotOpen };
        sessionStorage.setItem(RELOADED, String(Date.now()));
        location.reload();
        return new Promise<never>(() => {});
      },
    ),
  );
}

const CookSide = part(loadCook, (m) => m.CookSide);
const Zepto = part(loadZepto, (m) => m.Zepto);
const Groceries = part(loadGroceries, (m) => m.Groceries);
const AtHome = part(loadAtHome, (m) => m.AtHome);
const List = part(loadList, (m) => m.List);
const House = part(loadHouse, (m) => m.House);
const Dish = part(loadDish, (m) => m.Dish);
const Money = part(loadMoney, (m) => m.Money);

export function App() {
  const loc = useLocation();
  useEffect(watchFood, []);
  // Reading the phone's saved copy of the screens (lib/keep.ts) takes a moment; nothing decides
  // where to go until it is in, so a link to Week still lands on Week.
  const restoring = useIsRestoring();
  if (!isConfigured) return <NotConnected />;
  if (restoring) return <div className="app"><Spinner /></div>;
  // One app, two sides. The cook's side lives under /cook, and her WhatsApp login link lands there.
  const cook = isCookLoginLink(loc.hash) || loc.pathname === "/cook" || loc.pathname.startsWith("/cook/");
  return (
    <div className="app">
      <Suspense fallback={<Spinner />}>{cook ? <CookSide /> : <Family />}</Suspense>
      <Flash />
    </div>
  );
}

/** The front door of a home that is set up: Groceries when back from Zepto's sign-in, the tour the first time, else Today.
 *  Nothing else decides where the app opens. Only a failed sign-in stays in the address, so Groceries can say so. */
function FrontDoor({ zepto, tourSeen }: { zepto: string | null; tourSeen: boolean }) {
  if (zepto !== null) return <Navigate to={zepto === "failed" ? "/groceries?zepto=failed" : "/groceries"} replace />;
  return tourSeen ? <Home /> : <Navigate to="/tour" replace />;
}

function Family() {
  const { loading, error, active, householdId } = useSession();
  const facts = useFacts(householdId);
  const cook = useCookFacts();
  const loc = useLocation();

  if (error)
    return (
      <div className="page no-nav">
        <div className="error">{error}</div>
        <button className="btn" onClick={() => location.reload()}>
          Try again
        </button>
      </div>
    );
  if (loading || (!active && cook.isPending)) return <Spinner />;

  if (!active) {
    // A phone signed in as a cook, and in no family, opens on the cook's side.
    if (cook.data && loc.pathname === "/") return <Navigate to="/cook" replace />;
    return (
      <Routes>
        <Route path="/create" element={<CreateHome />} />
        <Route path="/join" element={<JoinHome />} />
        <Route path="*" element={loc.pathname === "/" ? <Welcome /> : <Navigate to={`/${loc.search}`} replace />} />
      </Routes>
    );
  }
  if (active.status === "waiting") {
    return (
      <Routes>
        <Route path="/join" element={<JoinHome />} />
        <Route path="/create" element={<CreateHome />} />
        <Route path="*" element={<Waiting />} />
      </Routes>
    );
  }
  if (!facts.data) return facts.error ? <div className="page"><div className="error">{String((facts.error as Error).message)}</div></div> : <Spinner />;

  const step = facts.data.household.setup_step;
  // The database counts three saved steps; the screens are four. After the home's name comes how it eats.
  const resume = step === 2 && !facts.data.household.regulars?.length ? "taste" : step;
  // Setup is finished and seen: the phone's back must not walk into it again. House edits with ?edit.
  const setupOver = step >= 3 && Boolean(active.tour_seen_at) && !loc.search.includes("edit");
  return (
    <>
      {step >= 3 && <HoldForFeedback householdId={facts.data.household.id} />}
      {step >= 3 && <LoadTheRestSoon />}
    <Routes>
      <Route path="/setup/:step" element={setupOver ? <Navigate to="/" replace /> : <Setup />} />
      <Route path="/create" element={<Navigate to="/" replace />} />
      <Route path="/join" element={<JoinHome />} />
      {step < 3 ? (
        <Route path="*" element={<Navigate to={`/setup/${resume}`} replace />} />
      ) : (
        <>
          {/* Back from Zepto's sign-in: the server returns people to the front door with ?zepto=done. */}
          <Route path="/" element={<FrontDoor zepto={new URLSearchParams(loc.search).get("zepto")} tourSeen={Boolean(active.tour_seen_at)} />} />
          <Route path="/tour" element={<Tour />} />
          <Route path="/start-cook" element={<StartCook />} />
          <Route path="/pick" element={<PickStart />} />
          <Route path="/pick/:date/:meal" element={<Pick />} />
          <Route path="/find/:date/:meal" element={<Find />} />
          <Route path="/order/:date/:meal" element={<Order />} />
          <Route path="/more" element={<More />} />
          <Route path="/check/:date" element={<CheckDay />} />
          <Route path="/tomorrow/:date" element={<Tomorrow />} />
          <Route path="/tomorrow/:date/needs" element={<TomorrowNeeds />} />
          <Route path="/list" element={<List />} />
          <Route path="/week" element={<Week />} />
          <Route path="/house" element={<House />} />
          <Route path="/groceries" element={<Groceries />} />
          {/* The Table tab was folded into Week; old links still land somewhere useful. */}
          <Route path="/table" element={<Navigate to="/week" replace />} />
          <Route path="/at-home" element={<AtHome />} />
          <Route path="/kitchen" element={<Navigate to="/at-home" replace />} />
          <Route path="/money" element={<Money />} />
          <Route path="/zepto" element={<Zepto />} />
          <Route path="/dish/:mealId/:position" element={<Dish />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/cook" element={<EditCook />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </>
      )}
    </Routes>
    </>
  );
}

function CouldNotOpen() {
  return (
    <div className="page no-nav">
      <div className="error">This page couldn't load. Check your internet and try again.</div>
      <button className="btn" onClick={() => location.reload()}>
        Try again
      </button>
    </div>
  );
}

function NotConnected() {
  return (
    <div className="app">
      <div className="page no-nav">
        <div className="hero">
          <div className="logo">S</div>
          <h2>Sorted isn't connected yet</h2>
          <p className="muted">This copy of the app doesn't know where its database is. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY and open it again.</p>
        </div>
      </div>
    </div>
  );
}

/** Once the home is on the screen: Sorted's dishes, so Pick food doesn't wait for them, and the parts above.
 *  Not before: on a slow phone they would hold up the home itself. */
function LoadTheRestSoon() {
  useCatalog();
  useEffect(() => {
    const go = () => {
      for (const load of [loadDish, loadGroceries, loadZepto, loadHouse, loadList, loadAtHome, loadMoney]) load().catch(() => {});
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 2500 });
    else setTimeout(go, 1500);
  }, []);
  return null;
}
