// You: what belongs to the person holding this phone. The home itself is in House.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { RowLink, Sheet, Top } from "../components/ui";
import { useFacts } from "../lib/data";
import { formatHouseCode } from "../lib/engines";
import { goBack } from "../lib/back";
import { useSession } from "../lib/session";
import { capital } from "./common";
import { ShareMenu } from "./Extras";
import { openFeedback } from "./Feedback";
import { LeaveSheet } from "./People";
import { CookForm } from "./Setup";
import { flash } from "../components/Flash";
import "./start.css";
import "./house.css";

export function Settings() {
  const { householdId, active, signOut } = useSession();
  const f = useFacts(householdId).data;
  const [open, setOpen] = useState<"out" | "leave" | null>(null);
  if (!f) return <div className="page" />;
  const name = capital(active?.username ?? "");
  const close = () => setOpen(null);
  const diet = { jain: "Jain", veg: "Veg", egg: "Veg and egg", nonveg: "Non-veg" }[(f.household.diet ?? "veg") as "jain" | "veg" | "egg" | "nonveg"] ?? "Veg";
  return (
    <div className="page no-nav house">
      <Top back="/more" />
      <header className="page-head">
        <h1 className="hl-big">You</h1>
      </header>
      <div>
        <div className="info-row">
          <span className="grow stack tight">
            <b>{name}</b>
            <span className="sub">Signed in to {f.household.name}</span>
          </span>
        </div>
        <Alerts />
        <RowLink title="Taste and diet" sub={`${diet}${f.household.no_onion_garlic && f.household.diet !== "jain" ? ", no onion or garlic" : ""}`} to="/setup/taste?edit" />
        <ShareMenu facts={f} />
        <RowLink title="Tell us what you think" sub="Say it or type it. Or hold a blank part of any screen for three seconds" onClick={openFeedback} />
        <RowLink title="See how Sorted works" to="/tour" />
        <RowLink title="Sign out on this phone" onClick={() => setOpen("out")} />
        <RowLink title={`Leave ${f.household.name}`} onClick={() => setOpen("leave")} />
      </div>
      {open && (
        <Sheet onClose={close}>
          {open === "leave" ? (
            <LeaveSheet f={f} onClose={close} />
          ) : (
            <>
              <h3>Sign out on this phone?</h3>
              <span className="muted">
                Your home stays as it is. To come back, use the name {active?.username} and the house code <span style={{ whiteSpace: "nowrap" }}>{formatHouseCode(f.household.house_code)}</span>.{(f.members?.length ?? 1) > 1 ? " Someone at home then lets you in." : ""}
              </span>
              <button className="btn" onClick={signOut}>
                Sign out
              </button>
              <button className="btn secondary" onClick={close}>
                Stay
              </button>
            </>
          )}
        </Sheet>
      )}
    </div>
  );
}

/** Only the phone itself can turn alerts off again, so once they are on (or blocked) this just says so. */
function Alerts() {
  const [state, setState] = useState(typeof Notification === "undefined" ? null : Notification.permission);
  if (!state) return null;
  if (state === "default") return <RowLink title="Alerts on this phone" sub="Off. Tap to turn on, while Sorted is open" onClick={async () => setState(await Notification.requestPermission())} />;
  return (
    <div className="info-row">
      <span className="grow stack tight">
        <b>Alerts on this phone</b>
        <span className="sub">{state === "granted" ? "On, while Sorted is open" : "Off. Turn them on in your phone's settings for this app"}</span>
      </span>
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
      <Top back="/house" />
      <div className="start-head">
        <h1 className="hl-big mid">{f.cook ? `Edit ${f.cook.name}` : "Add your cook"}</h1>
      </div>
      <CookForm
        facts={f}
        submitLabel="Save"
        onDone={() => {
          flash(f.cook ? `Saved ${f.cook.name}'s details` : "Cook added");
          goBack(nav, "/house");
        }}
      />
    </div>
  );
}
