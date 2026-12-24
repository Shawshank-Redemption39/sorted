import { NotifyOptIn, ShareMenu } from "./Extras";
import { JoinAsks } from "./JoinAsks";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Chip, ErrorNote, Sheet, Top, useToast } from "../components/ui";
import { rpc, useFacts, usePeople, useRefreshFacts } from "../lib/data";
import { addDays, clock, formatHouseCode, ist, shortDay, type Weekday } from "../lib/engines";
import { goBack } from "../lib/back";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { CookForm } from "./Setup";
import { openFeedback } from "./Feedback";
import { useZepto } from "../lib/zepto";

const DAY_NAMES: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

type Person = { id: string; username: string; role: string; status: string; created_at?: string };

/** The home's join link: the thing family members tap. One place builds it, for Profile and the Today prompt. */
export const joinLinkFor = (houseCode: string) => `${location.origin}${import.meta.env.BASE_URL}join?code=${houseCode}`;
export const joinShareText = (homeName: string, houseCode: string) => `Join ${homeName} on Sorted, so we plan the food together: ${joinLinkFor(houseCode)}`;

export function Settings() {
  const { householdId, isAdmin, active, signOut } = useSession();
  const f = useFacts(householdId).data;
  const z = useZepto(householdId).data;
  const people = usePeople(householdId);
  const refresh = useRefreshFacts();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [menu, setMenu] = useState<Person | null>(null);
  if (!f) return <div className="page" />;
  const today = ist(new Date()).date;
  const cook = f.cook?.name ?? "Your cook";
  const run = async (fn: string, args: Record<string, unknown>, done?: string) => {
    setError(null);
    setMenu(null);
    try {
      await rpc(fn, args);
      await Promise.all([refresh(), people.refetch()]);
      if (done) toast.show({ text: done });
      return true;
    } catch (e) {
      setError(friendlyError(e));
      return false;
    }
  };
  const link = joinLinkFor(f.household.house_code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.show({ text: "Link copied" });
    } catch {
      setError("Couldn't copy. Press and hold the link to copy it.");
    }
  };
  const list = (people.data ?? []) as Person[];
  const waiting = list.filter((p) => p.status === "waiting");
  const inHome = list.filter((p) => p.status === "active");
  const otherAdmins = inHome.filter((p) => p.role === "admin" && p.id !== active?.id).length;
  // The super admin set up the home: the earliest admin still in it (the database uses the same rule).
  // They can remove anyone, admins too; other admins remove plain members; nobody removes them.
  const superId = [...inHome].sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin") || (a.created_at ?? "").localeCompare(b.created_at ?? ""))[0]?.id;
  const amSuper = superId === active?.id;
  const canRemove = (p: Person) => p.id !== superId && p.id !== active?.id && (amSuper || (isAdmin && p.role !== "admin"));
  const others = inHome.filter((p) => p.id !== active?.id).length;
  const mustHandOver = isAdmin && others > 0 && otherAdmins === 0;

  return (
    <div className="page no-nav">
      <Top back="/" title="Profile and home" />
      <ErrorNote error={error} />

      <div className="card invite">
        <h3>Your home's link</h3>
        <span className="small muted">Anyone in your home taps it to join. {isAdmin ? "You let them in." : "An admin lets them in."}</span>
        <div className="code-row">
          <span className="code">{formatHouseCode(f.household.house_code)}</span>
          <span className="small muted">house code</span>
        </div>
        <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(joinShareText(f.household.name, f.household.house_code))}`} target="_blank" rel="noreferrer">
          Share on WhatsApp
        </a>
        <button className="btn secondary" onClick={copy}>
          Copy link
        </button>
        {isAdmin && (
          <button className="link" onClick={() => run("reset_house_code", { p_household: f.household.id }, "New link made. The old one stops working.")}>
            Make a new link
          </button>
        )}
      </div>

      <JoinAsks f={f} />

      <div className="section-title">People in {f.household.name}</div>
      <div className="card flat">
        {inHome.map((p) => {
          const me = p.id === active?.id;
          const canAct = me || canRemove(p) || (isAdmin && p.role !== "admin");
          return (
            <div key={p.id} className="item">
              <span className="avatar sm" aria-hidden="true">
                {p.username.slice(0, 1).toUpperCase()}
              </span>
              <div className="grow stack tight">
                <span className="name">
                  {p.username}
                  {me && " (you)"}
                </span>
                <span className="sub">{p.id === superId ? "Super admin · set up the home" : p.role === "admin" ? "Admin" : "Member"}</span>
              </div>
              {canAct && (
                <button className="more-dots" aria-label={me ? "Your options" : `Options for ${p.username}`} onClick={() => setMenu(p)}>
                  ⋯
                </button>
              )}
            </div>
          );
        })}
        {!waiting.length && !isAdmin && <span className="small muted">Ask an admin to let new people in.</span>}
      </div>

      <div className="section-title">Your cook</div>
      <div className="card">
        {f.cook && f.schedule ? (
          <>
            <div className="row between">
              <div className="stack tight">
                <h3>{f.cook.name}</h3>
                <span className="small muted">
                  {f.cook.phone ?? "No WhatsApp number yet"} · cooks {f.schedule.meals.join(" and ") || "lunch and dinner"} · comes at {clock(f.schedule.arrives_at)} · off {f.schedule.days_off.map((d) => DAY_NAMES[d]).join(", ") || "never"}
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
                Send {cook} the link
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
            <div className="field">
              <label>Language {cook} reads on WhatsApp</label>
              <div className="chips">
                {([["hinglish", "Hinglish"], ["en", "English"]] as const).map(([code, name]) => {
                  const on = (f.cook!.language === "en" ? "en" : "hinglish") === code;
                  return (
                    <Chip key={code} on={on} onClick={() => !on && run("set_cook_language", { p_household: f.household.id, p_language: code }, `${cook} will get WhatsApp in ${name}`)}>
                      {name}
                    </Chip>
                  );
                })}
              </div>
              <span className="small muted">{cook} can also change it by sending "English" or "Hinglish". More languages are coming.</span>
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
        <Link className="item" to="/zepto">
          <span className="grow name">Zepto</span>
          <span className="sub">{z?.connected && !z.needs_signin ? "Connected" : "Not connected · Connect"} ›</span>
        </Link>
        <Link className="item" to="/setup/taste?edit">
          <span className="grow name">Taste and diet</span>
          <span className="sub">›</span>
        </Link>
        <Link className="item" to="/kitchen">
          <span className="grow name">Kitchen</span>
          <span className="sub">›</span>
        </Link>
        <Link className="item" to="/money#pay">
          <span className="grow name">{cook}'s salary</span>
          <span className="sub">›</span>
        </Link>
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
        <NotifyOptIn />
        <ShareMenu facts={f} />
        <button className="link" onClick={() => setSigningOut(true)} style={{ textAlign: "left" }}>
          Sign out on this phone
        </button>
        <span className="small muted">Signed in as {active?.username}. Use the same name and the house code to come back.</span>
      </div>

      {menu && (
        <Sheet onClose={() => setMenu(null)}>
          {menu.id === active?.id ? (
            <>
              <h3>Leave {f.household.name}?</h3>
              {mustHandOver ? (
                <span className="small muted">You're the only admin. Make someone else an admin first, using the ⋯ next to their name.</span>
              ) : (
                <>
                  <span className="small muted">
                    {others
                      ? "You'll stop seeing this home's food. Someone here can let you back in with the link."
                      : "You're the only one here, so nobody could let you back in. To stop using Sorted on this phone, sign out instead: your home stays as it is."}
                  </span>
                  {!others && (
                    <button className="btn" onClick={signOut}>
                      Sign out instead
                    </button>
                  )}
                  <button
                    className="btn danger"
                    onClick={async () => {
                      if (await run("leave_home", { p_household: f.household.id })) await signOut();
                    }}
                  >
                    Leave the home
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <h3>{menu.username}</h3>
              {isAdmin && menu.role !== "admin" && (
                <button className="btn secondary" onClick={() => run("make_admin", { p_member_id: menu.id }, `${menu.username} is now an admin`)}>
                  Make admin
                </button>
              )}
              {canRemove(menu) && (
                <button className="btn danger" onClick={() => run("remove_member", { p_member_id: menu.id }, `${menu.username} removed`)}>
                  Remove from home
                </button>
              )}
            </>
          )}
          <button className="btn ghost" onClick={() => setMenu(null)}>
            Cancel
          </button>
        </Sheet>
      )}
      {signingOut && (
        <Sheet onClose={() => setSigningOut(false)}>
          <h3>Sign out on this phone?</h3>
          <span className="small muted">
            Your home and its food stay as they are. To come back, use the name {active?.username} and the house code.
          </span>
          <button className="btn" onClick={signOut}>
            Sign out
          </button>
          <button className="btn secondary" onClick={() => setSigningOut(false)}>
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
      <CookForm facts={f} submitLabel="Save" onDone={() => goBack(nav, "/settings")} />
    </div>
  );
}
