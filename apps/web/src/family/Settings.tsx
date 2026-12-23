import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Chip, ConfirmSheet, ErrorNote, Icon, Sheet, Top, flash, useToast, type IconName } from "../components/ui";
import { rpc, useFacts, usePeople, useRefreshFacts } from "../lib/data";
import { addDays, clock, formatHouseCode, ist, shortDay, type Weekday } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { CookForm } from "./Setup";
import { openFeedback } from "./Feedback";
import { useZepto } from "../lib/zepto";
import "./more.css";
import "./start.css";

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
  // Anything that can't be taken back asks once first, saying what will happen.
  const [confirm, setConfirm] = useState<{ title: string; body: string; yes: string; danger?: boolean; go: () => Promise<unknown> } | null>(null);
  const [confirming, setConfirming] = useState(false);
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
    <div className="page no-nav start profile">
      <Top back="/" />
      <div className="start-head">
        <span className="kicker-k">{active?.username ? `Signed in as ${active.username}` : "Profile"}</span>
        <h1 className="hl-big mid">Profile and home</h1>
      </div>
      <ErrorNote error={error} />

      {isAdmin &&
        waiting.map((p) => (
          <div key={p.id} className="card ask">
            <h3>{p.username} wants to join</h3>
            <div className="row">
              <button className="btn sm" onClick={() => run("approve_member", { p_member_id: p.id }, `${p.username} is in`)}>
                Let in
              </button>
              <button
                className="btn sm ghost"
                onClick={() =>
                  setConfirm({
                    title: `Decline ${p.username}?`,
                    body: `${p.username} won't get in. If this was a mistake, they can ask again with your home's link.`,
                    yes: "Decline",
                    danger: true,
                    go: () => run("remove_member", { p_member_id: p.id }, `${p.username} declined`),
                  })
                }
              >
                Decline
              </button>
            </div>
          </div>
        ))}

      <section className="pf-sec">
        <h2 className="pf-h">People in {f.household.name}</h2>
        <div className="pf-people">
          {inHome.map((p) => {
            const me = p.id === active?.id;
            const canAct = me || canRemove(p) || (isAdmin && p.role !== "admin");
            const body = (
              <>
                <span className={`pf-av${me ? " me" : ""}`} aria-hidden="true">
                  {p.username.slice(0, 1).toUpperCase()}
                  {p.role === "admin" && <i className="pf-star">★</i>}
                </span>
                <b>{p.username}</b>
                <small>{me && "You · "}{p.id === superId ? "Super admin" : p.role === "admin" ? "Admin" : "Member"}</small>
              </>
            );
            return canAct ? (
              <button key={p.id} type="button" className="pf-person" aria-label={me ? "Your options" : `Options for ${p.username}`} onClick={() => setMenu(p)}>
                {body}
              </button>
            ) : (
              <span key={p.id} className="pf-person">
                {body}
              </span>
            );
          })}
        </div>
        {!waiting.length && !isAdmin && <span className="small muted">Ask an admin to let new people in.</span>}
      </section>

      <section className="pf-sec">
        <h2 className="pf-h">Your home's link</h2>
        <span className="hl-sub">Anyone in your home taps it to join. {isAdmin ? "You let them in." : "An admin lets them in."}</span>
        <div className="pf-code">
          <span className="code">{formatHouseCode(f.household.house_code)}</span>
          <span className="kicker-k">house code</span>
        </div>
        <span className="small muted link-text" aria-label="The link">
          {link}
        </span>
        <div className="pf-btns">
          <a className="btn secondary" href={`https://wa.me/?text=${encodeURIComponent(joinShareText(f.household.name, f.household.house_code))}`} target="_blank" rel="noreferrer">
            Share on WhatsApp
          </a>
          <button className="mini" onClick={copy}>
            Copy link
          </button>
        </div>
        {isAdmin && (
          <button
            className="link"
            style={{ alignSelf: "flex-start" }}
            onClick={() =>
              setConfirm({
                title: "Make a new link?",
                body: "The link and house code you shared before stop working at once. People already in the home stay in. Anyone who hasn't joined yet needs the new link.",
                yes: "Make a new link",
                go: () => run("reset_house_code", { p_household: f.household.id }, "New link made. The old one stops working."),
              })
            }
          >
            Make a new link
          </button>
        )}
      </section>

      <section className="pf-sec">
        <h2 className="pf-h">Your cook</h2>
        {f.cook && f.schedule ? (
          <>
            <div className="pf-cook">
              <span className="pf-av big" aria-hidden="true">
                {f.cook.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="grow stack tight">
                <b className="pf-name">{f.cook.name}</b>
                <span className="small muted">
                  {f.cook.phone ?? "No WhatsApp number yet"} · cooks {f.schedule.meals.join(" and ") || "lunch and dinner"} · comes at {clock(f.schedule.arrives_at)} · off {f.schedule.days_off.map((d) => DAY_NAMES[d]).join(", ") || "never"}
                </span>
                <span className={`st ${f.cook.consent_at ? "ok" : "no"}`}>{f.cook.consent_at ? "Has started using Sorted on WhatsApp" : "Hasn't messaged Sorted yet"}</span>
              </div>
            </div>
            <div className="pf-btns">
              {f.cook.phone ? (
                <Link className="btn secondary" to="/start-cook">
                  Send {cook} the link
                </Link>
              ) : (
                isAdmin && (
                  <Link className="btn secondary" to="/settings/cook">
                    Add {cook}'s number
                  </Link>
                )
              )}
              {isAdmin && (
                <Link className="mini" to="/settings/cook">
                  Edit
                </Link>
              )}
            </div>
            <div className="field start-field">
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
            <div className="field start-field">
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
              <span className="small muted">
                Sorted's WhatsApp messages come in Hinglish or English for now. {cook} can switch by sending "English" or "Hinglish". The cook app itself reads in seven languages, which {cook} picks there.
              </span>
            </div>
          </>
        ) : (
          <Link className="btn secondary" to="/settings/cook">
            Add your cook
          </Link>
        )}
      </section>

      <section className="pf-sec">
        <h2 className="pf-h">More</h2>
        <div className="pf-rows">
          {(
            [
              ["/zepto", "basket", "Zepto", z?.connected && !z.needs_signin ? "Connected" : "Not connected · Connect"],
              ["/setup/taste?edit", "heart", "Taste and diet", "What your home eats"],
              ["/kitchen", "kitchen", "Kitchen", "Shopping list and what's at home"],
              ["/money", "rupee", `${cook}'s pay`, "Monthly pay and the food budget"],
            ] as [string, IconName, string, string][]
          ).map(([to, icon, name, sub]) => (
            <Link key={to} className="pf-row" to={to}>
              <span className="pf-ic">
                <Icon name={icon} />
              </span>
              <span className="grow stack tight">
                <span className="name">{name}</span>
                <span className="sub">{sub}</span>
              </span>
              <span className="chev" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <section className="pf-sec">
        <h2 className="pf-h">This phone</h2>
        <div className="pf-rows">
          <Link className="pf-row" to="/tour">
            <span className="grow stack tight">
              <span className="name">Replay the tour</span>
              <span className="sub">How Sorted plans two days ahead</span>
            </span>
            <span className="chev" aria-hidden="true" />
          </Link>
          <button className="pf-row" onClick={openFeedback}>
            <span className="grow stack tight">
              <span className="name">Send feedback about the app</span>
              <span className="sub">Or hold a blank part of any screen for three seconds</span>
            </span>
            <span className="chev" aria-hidden="true" />
          </button>
          <button className="pf-row" onClick={() => setSigningOut(true)}>
            <span className="grow stack tight">
              <span className="name out">Sign out on this phone</span>
              <span className="sub">Signed in as {active?.username}. Come back with the same name and the house code.</span>
            </span>
          </button>
        </div>
      </section>

      {menu && (
        <Sheet onClose={() => setMenu(null)}>
          {menu.id === active?.id ? (
            <>
              <h3>Leave {f.household.name}?</h3>
              {mustHandOver ? (
                <span className="small muted">You're the only admin. Make someone else an admin first, using the ⋯ next to their name.</span>
              ) : (
                <>
                  <span className="small muted">You'll stop seeing this home's food. Someone here can let you back in with the link.</span>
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
                <button
                  className="btn danger"
                  onClick={() => {
                    const who = menu;
                    setMenu(null);
                    setConfirm({
                      title: `Remove ${who.username}?`,
                      body: `${who.username} stops seeing ${f.household.name}'s food on every phone, straight away. To come back they ask again with your home's link, and an admin lets them in.`,
                      yes: `Remove ${who.username}`,
                      danger: true,
                      go: () => run("remove_member", { p_member_id: who.id }, `${who.username} removed`),
                    });
                  }}
                >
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
      {confirm && (
        <ConfirmSheet
          title={confirm.title}
          body={confirm.body}
          yes={confirm.yes}
          danger={confirm.danger}
          busy={confirming}
          onClose={() => setConfirm(null)}
          onYes={async () => {
            setConfirming(true);
            await confirm.go();
            setConfirming(false);
            setConfirm(null);
          }}
        />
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
    <div className="page no-nav start setup">
      <Top back="/settings" />
      <div className="start-head">
        <h1 className="hl-big mid">{f.cook ? `Edit ${f.cook.name}` : "Add your cook"}</h1>
      </div>
      <CookForm
        facts={f}
        submitLabel="Save"
        onDone={() => {
          flash(f.cook ? `Saved ${f.cook.name}'s details` : "Cook added");
          nav("/settings", { replace: true });
        }}
      />
    </div>
  );
}
