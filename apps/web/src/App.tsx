import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Spinner } from "./components/ui";
import { CreateHome, JoinHome, Waiting, Welcome } from "./family/Welcome";
import { Setup, SETUP_STEPS } from "./family/setup/Setup";
import { Home } from "./family/Home";
import { Kitchen } from "./family/kitchen/Kitchen";
import { Settings } from "./family/settings/Settings";
import { Pick } from "./family/plan/Pick";
import { Week } from "./family/plan/Week";
import { List } from "./family/list/List";
import { WeeklyCheck } from "./family/kitchen/WeeklyCheck";
import { useSession } from "./lib/session";
import { CookApp, CookLogin } from "./cook/CookApp";
import { isConfigured } from "./lib/supabase";

export function App() {
  if (!isConfigured) return <NotConnected />;
  return (
    <div className="app">
      <Routes>
        <Route path="/cook" element={<CookEntry />} />
        <Route path="/*" element={<Family />} />
      </Routes>
    </div>
  );
}

function CookEntry() {
  const loc = useLocation();
  return new URLSearchParams(loc.search).has("t") ? <CookLogin /> : <CookApp />;
}

function Family() {
  const { loading, error, active, home } = useSession();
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
  if (loading) return <Spinner />;

  // Not in any home yet on this phone.
  if (!active) {
    return (
      <Routes>
        <Route path="/create" element={<CreateHome />} />
        <Route path="/join" element={<JoinHome />} />
        <Route path="*" element={loc.pathname === "/" ? <Welcome /> : <Navigate to={`/${loc.search}`} replace />} />
      </Routes>
    );
  }

  // Asked to join, not approved yet.
  if (active.status === "waiting" || !home) {
    return (
      <Routes>
        <Route path="/join" element={<JoinHome />} />
        <Route path="/create" element={<CreateHome />} />
        <Route path="*" element={<Waiting />} />
      </Routes>
    );
  }

  const inSetup = home.setup_step <= SETUP_STEPS;
  return (
    <Routes>
      <Route path="/setup/:step" element={<Setup />} />
      <Route path="/create" element={<CreateHome />} />
      <Route path="/join" element={<JoinHome />} />
      {inSetup ? (
        <Route path="*" element={<Navigate to={`/setup/${home.setup_step}`} replace />} />
      ) : (
        <>
          <Route path="/" element={<Home />} />
          <Route path="/plan" element={<Week />} />
          <Route path="/pick/:date/:meal" element={<Pick />} />
          <Route path="/list" element={<List />} />
          <Route path="/kitchen" element={<Kitchen />} />
          <Route path="/check" element={<WeeklyCheck />} />
          <Route path="/settings" element={<Settings />} />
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
