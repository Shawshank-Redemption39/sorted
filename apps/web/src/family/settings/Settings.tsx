import { useState } from "react";
import { Link } from "react-router-dom";
import { BottomNav, Choice, ErrorNote, Stepper, Toggle, Top } from "../../components/ui";
import { CookCard, CookInvite, FamilyInvite } from "../../components/invite";
import { rpc, useCookLinks, useInvalidate, usePeople, type PersonRow } from "../../lib/data";
import { formatHouseCode } from "../../lib/engines";
import { useSession } from "../../lib/session";
import { friendlyError, supabase } from "../../lib/supabase";

export function Settings() {
  const { home, active, isAdmin, memberships, chooseHome, refresh, signOut } = useSession();
  const people = usePeople(home?.id);
  const cooks = useCookLinks(home?.id);
  const invalidate = useInvalidate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!home || !active) return null;
  const others = memberships.filter((m) => m.household_id !== home.id && m.status === "active");
  const waiting = (people.data ?? []).filter((p) => p.status === "waiting");
  const members = (people.data ?? []).filter((p) => p.status === "active");
  const admins = members.filter((p) => p.role === "admin").length;

  async function run(f: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await f();
      await invalidate("people", "home", "my-memberships");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <Top title="Settings" />
      <ErrorNote error={error} />

      {waiting.length > 0 && isAdmin && (
        <>
          <div className="section-title">Waiting for you</div>
          {waiting.map((p) => (
            <div key={p.id} className="card warn">
              <div className="row between">
                <div>
                  <h3>{p.username}</h3>
                  <div className="small muted">Asked to join {home.name}</div>
                </div>
              </div>
              <div className="row">
                <button className="btn small grow" disabled={busy} onClick={() => run(() => rpc("approve_member", { p_member_id: p.id }))}>
                  Let them in
                </button>
                <button className="btn danger small" disabled={busy} onClick={() => run(() => rpc("remove_member", { p_member_id: p.id }))}>
                  Decline
                </button>
              </div>
            </div>
          ))}
        </>
      )}

      <div className="section-title">Your home</div>
      <HomeDetails key={home.updated_at} />

      <div className="section-title">Family</div>
      <div className="card flat">
        {members.map((p) => (
          <PersonLine key={p.id} p={p} me={p.id === active.id} isAdmin={isAdmin} lastAdmin={p.role === "admin" && admins <= 1} busy={busy} run={run} />
        ))}
        <div className="list-row" style={{ cursor: "default" }}>
          <div className="grow">
            <div className="title">Notifications for me</div>
            <div className="sub">Menu reminders and alerts on this phone</div>
          </div>
          <Toggle label="Notifications" on={active.notifications} onChange={(v) => run(() => rpc("set_my_notifications", { p_household: home.id, p_on: v }))} />
        </div>
      </div>
      <FamilyInvite code={home.house_code} homeName={home.name} />

      <div className="section-title">Cook</div>
      {(cooks.data ?? []).map((l) => (
        <CookCard key={`${l.id}-${l.status}`} link={l} isAdmin={isAdmin} />
      ))}
      <CookInvite code={home.house_code} homeName={home.name} />

      <div className="section-title">House code</div>
      <div className="card">
        <div className="code-box">{formatHouseCode(home.house_code)}</div>
        <p className="small muted">Anyone with this code can ask to join; nobody gets in until an admin approves. If it was shared too widely, make a new one. People already in stay in.</p>
        {isAdmin && (
          <button className="btn secondary" disabled={busy} onClick={() => confirm("Make a new house code? The old one stops working.") && run(() => rpc("reset_house_code", { p_household: home.id }))}>
            Make a new code
          </button>
        )}
      </div>

      {others.length > 0 && (
        <>
          <div className="section-title">Your other homes</div>
          <div className="card flat">
            {others.map((m) => (
              <button key={m.household_id} className="list-row" onClick={() => chooseHome(m.household_id)}>
                <div className="grow title">{m.household_name ?? "Home"}</div>
                <span className="pill grey">Switch</span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="stack" style={{ marginTop: 8 }}>
        <Link className="btn ghost" to="/join">
          Join another home
        </Link>
        <button className="btn ghost" onClick={() => signOut().then(refresh)}>
          Sign out of this phone
        </button>
        <p className="small muted center">To come back, join with the same house code and name ({active.username}). No approval is needed again.</p>
      </div>
      <BottomNav />
    </div>
  );
}

function PersonLine({ p, me, isAdmin, lastAdmin, busy, run }: { p: PersonRow; me: boolean; isAdmin: boolean; lastAdmin: boolean; busy: boolean; run: (f: () => Promise<unknown>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderTop: "1px solid var(--line)" }}>
      <button className="list-row" style={{ borderTop: 0 }} onClick={() => isAdmin && setOpen(!open)}>
        <div className="grow">
          <div className="title">
            {p.username}
            {me ? " (you)" : ""}
          </div>
          <div className="sub">{p.role === "admin" ? "Admin" : "Family"}</div>
        </div>
        {isAdmin && <span className="muted">{open ? "▴" : "▾"}</span>}
      </button>
      {open && (
        <div className="row" style={{ padding: "0 16px 14px" }}>
          {p.role !== "admin" && (
            <button className="btn secondary small grow" disabled={busy} onClick={() => run(() => rpc("make_admin", { p_member_id: p.id }))}>
              Make admin
            </button>
          )}
          <button
            className="btn danger small grow"
            disabled={busy || lastAdmin}
            title={lastAdmin ? "Make someone else admin first" : undefined}
            onClick={() => confirm(me ? "Leave this home?" : `Remove ${p.username}?`) && run(() => rpc("remove_member", { p_member_id: p.id }))}
          >
            {me ? "Leave home" : "Remove"}
          </button>
        </div>
      )}
    </div>
  );
}

function HomeDetails() {
  const { home, isAdmin, refresh } = useSession();
  const [name, setName] = useState(home!.name);
  const [eaters, setEaters] = useState(home!.default_eaters);
  const [mode, setMode] = useState(home!.cutoff_mode);
  const [budget, setBudget] = useState(home!.week_budget_inr?.toString() ?? "");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty =
    name !== home!.name || eaters !== home!.default_eaters || mode !== home!.cutoff_mode || budget !== (home!.week_budget_inr?.toString() ?? "");

  async function save() {
    setError(null);
    const patch: Record<string, unknown> = { name: name.trim(), default_eaters: eaters, cutoff_mode: mode };
    if (isAdmin) patch.week_budget_inr = budget ? Math.max(0, Math.round(Number(budget))) : null;
    const { error } = await supabase.from("households").update(patch).eq("id", home!.id);
    if (error) return setError(friendlyError(error));
    setSaved(true);
    await refresh();
  }

  return (
    <div className="card">
      <div className="field">
        <label htmlFor="sn">Home name</label>
        <input id="sn" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="row between">
        <h3>People eating most days</h3>
        <Stepper value={eaters} onChange={setEaters} min={1} max={20} />
      </div>
      <div className="stack tight">
        <h3>Menu decided</h3>
        <Choice on={mode === "same_day"} onClick={() => setMode("same_day")} title="Same day" sub="9:00 AM for lunch, 5:00 PM for dinner" />
        <Choice on={mode === "night_before"} onClick={() => setMode("night_before")} title="The night before" sub="10:00 PM" />
      </div>
      {isAdmin && (
        <div className="field">
          <label htmlFor="bud">Weekly grocery budget (₹)</label>
          <input id="bud" className="input" inputMode="numeric" placeholder="e.g. 3500" value={budget} onChange={(e) => setBudget(e.target.value.replace(/\D/g, ""))} />
          <span className="small muted">Everyone in the home can see the budget.</span>
        </div>
      )}
      <ErrorNote error={error} />
      {dirty ? (
        <button className="btn" disabled={!name.trim()} onClick={save}>
          Save changes
        </button>
      ) : (
        saved && <p className="small muted">Saved.</p>
      )}
      <Link className="btn secondary" to="/setup/2">
        Change dishes, diet and kitchen
      </Link>
    </div>
  );
}
