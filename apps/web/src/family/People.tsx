// The people of the home, as House shows them: who is in, letting someone in, inviting, leaving.
import { useState } from "react";
import { ErrorNote, RowLink } from "../components/ui";
import { flash } from "../components/Flash";
import { atMyDoor, usePeople, type PersonRow } from "../lib/data";
import { formatHouseCode, type HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { capital, useRun } from "./common";

/** The home's join link: the thing family members tap. One place builds it. */
export const joinLinkFor = (houseCode: string) => `${location.origin}${import.meta.env.BASE_URL}join?code=${houseCode}`;
export const joinShareText = (homeName: string, houseCode: string) => `Join ${homeName} on Sorted, so we plan the food together: ${joinLinkFor(houseCode)}`;

/** Who is in the home, who waits at the door, and what the person holding this phone may do about them. */
export function useHomePeople(f: HomeFacts) {
  const { active, isAdmin } = useSession();
  const people = usePeople(f.household.id);
  const { run, busy, error } = useRun();
  const list = (people.data ?? []) as (PersonRow & { created_at?: string })[];
  const inHome = list.filter((p) => p.status === "active");
  // The super admin set up the home: the earliest admin still in it (the database uses the same rule).
  // They can remove anyone, admins too; other admins remove plain members; nobody removes them.
  const superId = [...inHome].sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin") || (a.created_at ?? "").localeCompare(b.created_at ?? ""))[0]?.id;
  const others = inHome.filter((p) => p.id !== active?.id);
  return {
    list,
    isAdmin,
    superId,
    waiting: list.filter((p) => atMyDoor(p, isAdmin)),
    others: others.length,
    mustHandOver: isAdmin && others.length > 0 && !others.some((p) => p.role === "admin"),
    canRemove: (p: PersonRow) => p.id !== superId && p.id !== active?.id && (superId === active?.id || (isAdmin && p.role !== "admin")),
    busy,
    error,
    /** Let in, make admin or remove; says so once it is saved. */
    change: async (fn: "approve_member" | "make_admin" | "remove_member", id: string, done: string) => {
      const ok = await run(fn, { p_member_id: id });
      if (ok) {
        await people.refetch();
        flash(done);
      }
      return ok;
    },
  };
}

export function PersonSheet({ f, id, onPaid, onLeave, onClose }: { f: HomeFacts; id: string; onPaid: () => void; onLeave: () => void; onClose: () => void }) {
  const h = useHomePeople(f);
  const p = h.list.find((x) => x.id === id);
  if (!p) return null;
  const me = p.id === f.me?.id;
  const name = capital(p.username);
  const admin = p.role === "admin";
  return (
    <>
      <h3>{me ? `${name} (you)` : name}</h3>
      <div>
        <div className="info-row">
          <span className="grow stack tight">
            <b>{p.id === h.superId ? "Admin, set up this home" : admin ? "Admin" : "Member"}</b>
            <span className="sub">{admin ? "Can let people in and set the salary" : "Can plan, shop and add payments"}</span>
          </span>
        </div>
        <RowLink title={me ? "What you paid" : `What ${name} paid`} onClick={onPaid} />
        {h.isAdmin && !admin && <RowLink title="Make admin" onClick={() => !h.busy && h.change("make_admin", p.id, `${name} is now an admin`)} />}
        {me && <RowLink title={`Leave ${f.household.name}`} onClick={onLeave} />}
      </div>
      <ErrorNote error={h.error} />
      {h.canRemove(p) && (
        <button className="btn secondary" disabled={h.busy} onClick={async () => (await h.change("remove_member", p.id, `${name} removed`)) && onClose()}>
          Remove from {f.household.name}
        </button>
      )}
    </>
  );
}

/** What someone at the door is asking: to join, or to come back in on a new phone. */
export function doorWords(p: PersonRow, me: string | undefined) {
  const name = capital(p.username);
  if (!p.return_of) return { title: `${name} wants to join`, sub: "Asked with your home's link", done: `${name} is in` };
  if (p.return_of === me) return { title: "Is this you on a new phone?", sub: "Let in only if it is", done: "Your other phone is in" };
  return { title: `${name} is on a new phone`, sub: `Check with ${name} first`, done: `${name} is back in` };
}

/** Someone tapped the home's link, or a known person is on a new phone. */
export function JoinSheet({ f, id, onClose }: { f: HomeFacts; id: string; onClose: () => void }) {
  const h = useHomePeople(f);
  const p = h.waiting.find((x) => x.id === id);
  if (!p) return <span>Already answered.</span>;
  const name = capital(p.username);
  const mine = p.return_of === f.me?.id;
  const words = doorWords(p, f.me?.id);
  return (
    <>
      <h3>{words.title}</h3>
      <span className="muted">
        {!p.return_of
          ? `${name} used your home's link. Once in, they can see the food, groceries and payments.`
          : `Another phone typed your home's code and ${mine ? "your name" : `the name ${name}`}. Once in, it can do everything ${mine ? "you" : name} can.${mine ? "" : ` Check with ${name} first.`}`}
      </span>
      <ErrorNote error={h.error} />
      <button className="btn" disabled={h.busy} onClick={async () => (await h.change("approve_member", id, words.done)) && onClose()}>
        {mine ? "Yes, let it in" : "Let them in"}
      </button>
      <button className="btn secondary" disabled={h.busy} onClick={async () => (await h.change("remove_member", id, p.return_of ? "That phone was not let in" : `${name} was not let in`)) && onClose()}>
        {!p.return_of ? "Not someone we know" : mine ? "Not me" : `Not ${name}`}
      </button>
    </>
  );
}

export function InviteSheet({ f }: { f: HomeFacts }) {
  const { isAdmin } = useSession();
  const { run, busy, error, setError } = useRun();
  const [copied, setCopied] = useState(false);
  const [fresh, setFresh] = useState(false);
  const code = f.household.house_code;
  const link = joinLinkFor(code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Couldn't copy. Press and hold the link to copy it.");
    }
  };
  return (
    <>
      <h3>Invite someone home</h3>
      <span className="muted">They tap the link, and {isAdmin ? "you let" : "an admin lets"} them in.</span>
      <div>
        <div className="info-row">
          <span className="grow stack tight">
            <b>{link.replace(/^https?:\/\//, "")}</b>
            <span className="sub">Your home's link</span>
          </span>
          <button className="tab-link" onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="info-row">
          <span className="grow stack tight">
            <b>{formatHouseCode(code)}</b>
            <span className="sub">House code, if they'd rather type it</span>
          </span>
        </div>
        {isAdmin && (
          <RowLink
            title="Make a new link"
            sub={fresh ? "New link made. The old one has stopped working" : "The old one stops working"}
            onClick={async () => {
              if (busy || !(await run("reset_house_code", { p_household: f.household.id }))) return;
              setFresh(true);
              setCopied(false);
            }}
          />
        )}
      </div>
      <ErrorNote error={error} />
      <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(joinShareText(f.household.name, code))}`} target="_blank" rel="noreferrer">
        Send on WhatsApp
      </a>
    </>
  );
}

/** Opened from your own circle in House, and from the You page. */
export function LeaveSheet({ f, onClose }: { f: HomeFacts; onClose: () => void }) {
  const { signOut, leaveHome } = useSession();
  const h = useHomePeople(f);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = async () => {
    setBusy(true);
    setError(null);
    try {
      await leaveHome(f.household.id);
      onClose();
      flash(`You left ${f.household.name}`);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  const stay = (
    <button className="btn ghost" onClick={onClose}>
      Stay
    </button>
  );
  if (h.mustHandOver)
    return (
      <>
        <h3>Leave {f.household.name}?</h3>
        <span className="muted">You're the only admin. Make someone else an admin first: in House, tap their circle.</span>
        {stay}
      </>
    );
  return (
    <>
      <h3>Leave {f.household.name}?</h3>
      <span className="muted">
        {h.others
          ? "You'll stop seeing this home's food. Someone here can let you back in with the link."
          : "You're the only one here, so nobody could let you back in. To stop using Sorted on this phone, sign out instead: your home stays as it is."}
      </span>
      <ErrorNote error={error} />
      {!h.others && (
        <button className="btn" onClick={signOut}>
          Sign out instead
        </button>
      )}
      <button className="btn danger" disabled={busy} onClick={leave}>
        Leave the home
      </button>
      {stay}
    </>
  );
}
