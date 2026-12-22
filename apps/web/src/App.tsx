import { lazy, Suspense, useEffect } from "react";
import { useIsRestoring } from "@tanstack/react-query";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { FlashToast, Spinner } from "./components/ui";
import { CreateHome, JoinHome, Waiting, Welcome } from "./family/Welcome";
import { Setup } from "./family/Setup";
import { StartCook, Tour } from "./family/Tour";
import { Home } from "./family/Home";
import { Pick, PickStart } from "./family/Pick";
import { CheckDay } from "./family/CheckDay";
import { Tomorrow, TomorrowNeeds } from "./family/Tomorrow";
import { List } from "./family/List";
import { EditCook, Settings } from "./family/Settings";
import { Week } from "./family/Week";
import { Eaten } from "./family/Eaten";
import { Dish } from "./family/Dish";
import { HoldForFeedback } from "./family/Feedback";
import { useCatalog } from "./lib/data";
import { useFacts } from "./lib/data";
import { useSession } from "./lib/session";
import { isConfigured } from "./lib/supabase";
import { isCookLoginLink, useCookFacts } from "./cook/data";

// The biggest parts that most opens don't need: the cook's side, and Zepto's screens (Groceries,
// Kitchen and Money share Zepto's code). They load on their own, and are fetched quietly right
// after the first screen shows (and kept by the app's offline copy), so a tap never waits on them.
const loadCook = () => import("./cook/CookSide");
const loadZepto = () => import("./family/Zepto");
const loadGroceries = () => import("./family/Groceries");
const loadKitchen = () => import("./family/Kitchen");
const loadMoney = () => import("./family/Money");
const CookSide = lazy(() => loadCook().then((m) => ({ default: m.CookSide })));
const Zepto = lazy(() => loadZepto().then((m) => ({ default: m.Zepto })));
const Groceries = lazy(() => loadGroceries().then((m) => ({ default: m.Groceries })));
const Kitchen = lazy(() => loadKitchen().then((m) => ({ default: m.Kitchen })));
const Money = lazy(() => loadMoney().then((m) => ({ default: m.Money })));

function useLoadTheRestSoon(cook: boolean) {
  useEffect(() => {
    const go = () => {
      if (cook) return void loadCook();
      for (const load of [loadGroceries, loadZepto, loadKitchen, loadMoney]) void load();
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 2500 });
    else setTimeout(go, 1500);
  }, [cook]);
}

export function App() {
  const loc = useLocation();
  useLoadTheRestSoon(loc.pathname === "/cook" || loc.pathname.startsWith("/cook/") || isCookLoginLink(loc.hash));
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
    </div>
  );
}

// A link to a page inside the app, opened on a phone that is not in a home yet: the person first
// joins or creates a home, and is then taken to the page they asked for. Someone already in a home
// goes straight there.
const AFTER_KEY = "sorted-after-welcome";
const FRONT_DOOR = ["/", "/create", "/join", "/tour"];
function rememberWhereTo(path: string, search: string) {
  if (!FRONT_DOOR.includes(path) && !path.startsWith("/setup") && !path.startsWith("/cook")) sessionStorage.setItem(AFTER_KEY, path + search);
}
function whereTo(): string | null {
  const to = sessionStorage.getItem(AFTER_KEY);
  return to && to.startsWith("/") && !to.startsWith("//") ? to : null;
}

/** The front door of a home that is set up: back from Zepto's sign-in, on to a remembered link, the tour, or Today. */
function FrontDoor({ zepto, search, tourSeen }: { zepto: boolean; search: string; tourSeen: boolean }) {
  const navigate = useNavigate();
  const to = zepto ? `/groceries${search}` : tourSeen ? whereTo() : null;
  useEffect(() => {
    if (!to) return;
    sessionStorage.removeItem(AFTER_KEY);
    navigate(to, { replace: true });
  }, [to, navigate]);
  if (to) return <Spinner />;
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
    rememberWhereTo(loc.pathname, loc.search);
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
  return (
    <>
      {step >= 3 && <HoldForFeedback householdId={facts.data.household.id} />}
      {step >= 3 && <LoadCatalog />}
      <FlashToast />
    <Routes>
      <Route path="/setup/:step" element={<Setup />} />
      <Route path="/create" element={<CreateHome />} />
      <Route path="/join" element={<JoinHome />} />
      {step < 3 ? (
        <Route path="*" element={<Navigate to={`/setup/${step}`} replace />} />
      ) : (
        <>
          {/* Back from Zepto's sign-in: the server returns people to the front door with ?zepto=done. */}
          <Route path="/" element={<FrontDoor zepto={new URLSearchParams(loc.search).has("zepto")} search={loc.search} tourSeen={Boolean(active.tour_seen_at)} />} />
          <Route path="/tour" element={<Tour />} />
          <Route path="/start-cook" element={<StartCook />} />
          <Route path="/pick" element={<PickStart />} />
          <Route path="/pick/:date/:meal" element={<Pick />} />
          <Route path="/check/:date" element={<CheckDay />} />
          <Route path="/tomorrow/:date" element={<Tomorrow />} />
          <Route path="/tomorrow/:date/needs" element={<TomorrowNeeds />} />
          <Route path="/list" element={<List />} />
          <Route path="/week" element={<Week />} />
          <Route path="/groceries" element={<Groceries />} />
          {/* The Table tab was folded into Week; old links still land somewhere useful. */}
          <Route path="/table" element={<Navigate to="/week" replace />} />
          <Route path="/kitchen" element={<Kitchen />} />
          <Route path="/money" element={<Money />} />
          <Route path="/eat" element={<Eaten />} />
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

/** Starts loading Sorted's dishes as soon as the home opens, so Pick food doesn't wait for them. */
function LoadCatalog() {
  useCatalog();
  return null;
}
