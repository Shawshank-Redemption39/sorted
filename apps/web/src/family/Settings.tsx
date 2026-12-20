import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Chip, ErrorNote, Sheet, Top, useToast } from "../components/ui";
import { rpc, useFacts, usePeople, useRefreshFacts } from "../lib/data";
import { addDays, clock, formatHouseCode, ist, shortDay, type Weekday } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { CookForm } from "./Setup";
import { openFeedback } from "./Feedback";

const DAY_NAMES: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export function Settings() {
  const { householdId, isAdmin, active, signOut } = useSession();
  const f = useFacts(householdId).data;
  const people = usePeople(householdId);
  const refresh = useRefreshFacts();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  const cook = f.cook?.name ?? "Your cook";
  const run = async (fn: string, args: Record<string, unknown>, done?: string) => {
    setError(null);
    try {
      await rpc(fn, args);
      await Promise.all([refresh(), people.refetch()]);
      if (done) toast.show({ text: done });
    } catch (e) {
      setError(friendlyError(e));
    }
  };
  const joinLink = `${location.origin}${import.meta.env.BASE_URL}join?code=${f.household.house_code}`;

  return (
    <div className="page no-nav">
      <Top back="/" title="Profile and home" />
      <ErrorNote error={error} />

      <div className="section-title">Your cook</div>
      <div className="card">
        {f.cook && f.schedule ? (
          <>
            <div className="row between">
              <div className="stack tight">
                <h3>{f.cook.name}</h3>
                <span className="small muted">
                  {f.cook.phone ?? "No WhatsApp number yet"} · comes at {clock(f.schedule.arrives_at)} · off {f.schedule.days_off.map((d) => DAY_NAMES[d]).join(", ") || "never"}
                </span>
                <span className="small muted">{f.cook.consent_at ? "Has started using Sorted on WhatsApp" : "Hasn't messaged Sorted yet"}</span>
              </div>
              {isAdmin && (
                <Link className="btn sm ghost" to="/settings/cook">
                  Edit
                </Link>
              )}
            </div>
            {f.cook.phone ? (
              <Link className="btn sm secondary" to="/start-cook">
                Show {cook} how to start
              </Link>
            ) : (
              isAdmin && (
                <Link className="btn sm secondary" to="/settings/cook">
                  Add {cook}'s WhatsApp number
                </Link>
              )
            )}
            <div className="field">
              <label>Days {cook} won't come</label>
              <div className="chips">
                {Array.from({ length: 8 }, (_, i) => addDays(today, i)).map((d) => {
                  const on = f.schedule!.leave_dates.includes(d);
                  return (
                    <Chip key={d} on={on} onClick={() => run("set_cook_leave", { p_household: f.household.id, p_date: d, p_on: !on })}>
                      {d === today ? "Today" : shortDay(d)} {Number(d.slice(8))}
                    </Chip>
                  );
                })}
              </div>
              <span className="small muted">{cook} can also tell Sorted directly: "kal chhutti".</span>
            </div>
          </>
        ) : (
          <Link className="btn" to="/settings/cook">
            Add your cook
          </Link>
        )}
      </div>

      <div className="section-title">More</div>
      <div className="card flat">
        <Link className="item" to="/setup/taste?edit">
          <span className="grow name">Taste and diet</span>
          <span className="sub">›</span>
        </Link>
        <Link className="item" to="/kitchen">
          <span className="grow name">Kitchen</span>
          <span className="sub">›</span>
        </Link>
        <Link className="item" to="/money">
          <span className="grow name">{cook}'s salary</span>
          <span className="sub">›</span>
        </Link>
      </div>

      <div className="section-title">Family</div>
      <div className="card">
        {(people.data ?? []).map((p) => (
          <div key={p.id} className="item">
            <div className="grow stack tight">
              <span className="name">
                {p.username}
                {p.id === active?.id && " (you)"}
              </span>
              <span className="sub">{p.status === "waiting" ? "Wants to join" : p.role === "admin" ? "Admin" : "Member"}</span>
            </div>
            {isAdmin && p.status === "waiting" && (
              <button className="btn sm" onClick={() => run("approve_member", { p_member_id: p.id }, `${p.username} is in`)}>
                Let in
              </button>
            )}
            {isAdmin && p.id !== active?.id && (
              <button className="link" onClick={() => run("remove_member", { p_member_id: p.id }, `${p.username} removed`)}>
                Remove
              </button>
            )}
          </div>
        ))}
        <div className="stack tight">
          <span className="small muted">House code for family members</span>
          <span style={{ fontWeight: 800, fontSize: 22, letterSpacing: 3 }}>{formatHouseCode(f.household.house_code)}</span>
        </div>
        <a className="btn sm secondary" href={`https://wa.me/?text=${encodeURIComponent(`Join our home on Sorted: ${joinLink}`)}`} target="_blank" rel="noreferrer">
          Send the invite on WhatsApp
        </a>
        {isAdmin && (
          <button className="link" onClick={() => run("reset_house_code", { p_household: f.household.id }, "New code made. The old one stops working.")}>
            Make a new code
          </button>
        )}
      </div>

      <div className="section-title">This phone</div>
      <div className="card">
        <Link className="link" to="/tour">
          Replay the tour
        </Link>
        <button className="link" onClick={openFeedback} style={{ textAlign: "left" }}>
          Send feedback about the app
        </button>
        <span className="small muted">Or hold a blank part of any screen for three seconds.</span>
        <button className="link" onClick={() => setLeaving(true)} style={{ textAlign: "left" }}>
          Sign out on this phone
        </button>
        <span className="small muted">Signed in as {active?.username}. Use the same name and the house code to come back.</span>
      </div>
      {leaving && (
        <Sheet onClose={() => setLeaving(false)}>
          <h3>Sign out on this phone?</h3>
          <span className="small muted">
            Your home and its food stay as they are. To come back, use the name {active?.username} and the house code.
          </span>
          <button className="btn" onClick={signOut}>
            Sign out
          </button>
          <button className="btn secondary" onClick={() => setLeaving(false)}>
            Stay signed in
          </button>
        </Sheet>
      )}
      {toast.node}
    </div>
  );
}

export function EditCook() {
  const nav = useNavigate();
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  if (!f) return null;
  return (
    <div className="page no-nav">
      <Top back="/settings" title={f.cook ? `Edit ${f.cook.name}` : "Add your cook"} />
      <CookForm facts={f} submitLabel="Save" onDone={() => nav("/settings", { replace: true })} />
    </div>
  );
}
