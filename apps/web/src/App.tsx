import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Spinner } from "./components/ui";
import { CreateHome, JoinHome, Waiting, Welcome } from "./family/Welcome";
import { Setup } from "./family/Setup";
import { StartCook, Tour } from "./family/Tour";
import { Home } from "./family/Home";
import { Pick, PickStart } from "./family/Pick";
import { CheckDay } from "./family/CheckDay";
import { List } from "./family/List";
import { EditCook, Settings } from "./family/Settings";
import { Week } from "./family/Week";
import { Table } from "./family/Table";
import { Kitchen } from "./family/Kitchen";
import { Money } from "./family/Money";
import { Dish } from "./family/Dish";
import { Zepto } from "./family/Zepto";
import { useFacts } from "./lib/data";
import { useSession } from "./lib/session";
import { isConfigured } from "./lib/supabase";
import { CookSide, isCookLoginLink } from "./cook/CookSide";
import { useCookFacts } from "./cook/data";

export function App() {
  const loc = useLocation();
  if (!isConfigured) return <NotConnected />;
  // One app, two sides. The cook's side lives under /cook, and her WhatsApp login link lands there.
  const cook = isCookLoginLink(loc.hash) || loc.pathname === "/cook" || loc.pathname.startsWith("/cook/");
  return <div className="app">{cook ? <CookSide /> : <Family />}</div>;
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
  if (loading || (!active && cook.isLoading)) return <Spinner />;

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
  return (
    <Routes>
      <Route path="/setup/:step" element={<Setup />} />
      <Route path="/create" element={<CreateHome />} />
      <Route path="/join" element={<JoinHome />} />
      {step < 3 ? (
        <Route path="*" element={<Navigate to={`/setup/${step}`} replace />} />
      ) : (
        <>
          {/* Back from Zepto's sign-in: the server returns people to the front door with ?zepto=done. */}
          <Route path="/" element={new URLSearchParams(loc.search).has("zepto") ? <Navigate to={`/zepto${loc.search}`} replace /> : active.tour_seen_at ? <Home /> : <Navigate to="/tour" replace />} />
          <Route path="/tour" element={<Tour />} />
          <Route path="/start-cook" element={<StartCook />} />
          <Route path="/pick" element={<PickStart />} />
          <Route path="/pick/:date/:meal" element={<Pick />} />
          <Route path="/check/:date" element={<CheckDay />} />
          <Route path="/list" element={<List />} />
          <Route path="/week" element={<Week />} />
          <Route path="/table" element={<Table />} />
          <Route path="/kitchen" element={<Kitchen />} />
          <Route path="/money" element={<Money />} />
          <Route path="/zepto" element={<Zepto />} />
          <Route path="/dish/:mealId/:position" element={<Dish />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/cook" element={<EditCook />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </>
      )}
    </Routes>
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
