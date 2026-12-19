import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Chip, ErrorNote, Sheet, Stepper, Top } from "../components/ui";
import { rpc, useFacts, useRefreshFacts } from "../lib/data";
import { clock, pronouns, type CookGender, type HomeFacts, type Meal, type Weekday } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";

export function Setup() {
  const { step } = useParams();
  const { householdId } = useSession();
  const facts = useFacts(householdId);
  if (!facts.data) return null;
  return step === "2" ? <StepCook facts={facts.data} /> : <StepHome facts={facts.data} />;
}

function Progress({ step }: { step: number }) {
  return (
    <div className="stack tight">
      <div className="dots" style={{ justifyContent: "flex-start" }}>
        {[1, 2].map((i) => (
          <span key={i} className={i <= step ? "on" : ""} />
        ))}
      </div>
      <span className="small muted">Step {step} of 2</span>
    </div>
  );
}

function StepHome({ facts }: { facts: HomeFacts }) {
  const nav = useNavigate();
  const refresh = useRefreshFacts();
  const [name, setName] = useState(facts.household.name);
  const [eaters, setEaters] = useState(facts.household.eaters);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await rpc("set_home_details", { p_household: facts.household.id, p_name: name, p_eaters: eaters });
      await refresh();
      nav("/setup/2");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page no-nav">
      <Progress step={1} />
      <h2>Who eats at home?</h2>
      <p className="muted">Your cook sees this with every menu: "Lunch, {eaters} log".</p>
      <div className="field">
        <label htmlFor="home">Home's name</label>
        <input id="home" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <span className="small muted">Your cook types this on WhatsApp on arriving, so keep it short.</span>
      </div>
      <div className="field">
        <label>People eating, usually</label>
        <Stepper value={eaters} onChange={setEaters} />
      </div>
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy || !name.trim()} onClick={save}>
          Next: your cook
        </button>
      </div>
    </div>
  );
}

const DAYS: [Weekday, string][] = [
  ["mon", "Mon"],
  ["tue", "Tue"],
  ["wed", "Wed"],
  ["thu", "Thu"],
  ["fri", "Fri"],
  ["sat", "Sat"],
  ["sun", "Sun"],
];
const MEALS: Meal[] = ["breakfast", "lunch", "dinner"];
const GENDERS: [CookGender, string][] = [
  [null, "Not said"],
  ["female", "Woman"],
  ["male", "Man"],
];

export function CookForm({ facts, submitLabel, onDone }: { facts: HomeFacts; submitLabel: string; onDone: () => void }) {
  const refresh = useRefreshFacts();
  const [name, setName] = useState(facts.cook?.name ?? "");
  const [phone, setPhone] = useState(facts.cook?.phone?.replace(/^\+91/, "") ?? "");
  const [arrives, setArrives] = useState(facts.schedule?.arrives_at ?? "10:30");
  const [off, setOff] = useState<Weekday[]>(facts.schedule?.days_off ?? ["sun"]);
  const [meals, setMeals] = useState<Meal[]>(facts.schedule?.meals ?? ["lunch", "dinner"]);
  // Not said unless the family says: the app then calls the cook "they".
  const [gender, setGender] = useState<CookGender>(facts.cook?.gender ?? null);
  const p = pronouns(gender);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const saved = facts.cook?.phone?.replace(/^\+91/, "") ?? "";
  const digits = phone.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  const shown = digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : phone.trim();
  // A new or changed number is shown back once, big, before it's saved.
  const submit = () => (digits && digits !== saved.replace(/\D/g, "") ? setConfirming(true) : save());
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  async function save() {
    setConfirming(false);
    setBusy(true);
    setError(null);
    try {
      await rpc("set_cook", { p_household: facts.household.id, p_name: name, p_phone: phone, p_arrives_at: arrives, p_days_off: off, p_meals: meals });
      await rpc("set_cook_gender", { p_household: facts.household.id, p_gender: gender });
      await refresh();
      onDone();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="field">
        <label htmlFor="cname">Cook's name</label>
        <input id="cname" className="input" placeholder="Rekha" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label>Gender (optional)</label>
        <div className="chips">
          {GENDERS.map(([g, l]) => (
            <Chip key={l} on={gender === g} onClick={() => setGender(g)}>
              {l}
            </Chip>
          ))}
        </div>
        <span className="small muted">Only changes the app's words for you: she, he or they. Your cook never sees this.</span>
      </div>
      <div className="field">
        <label htmlFor="cphone">WhatsApp number (you can add it later)</label>
        <input id="cphone" className="input" inputMode="tel" placeholder="98123 45678" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <span className="small muted">Talk to {p.them} first. Leave this empty for now and add it later in Settings. Sorted only replies when {p.they} write{p.s} to it. It never messages {p.them} first.</span>
      </div>
      <div className="field">
        <label htmlFor="carr">Usually arrives at</label>
        <input id="carr" className="input" type="time" value={arrives} onChange={(e) => setArrives(e.target.value)} />
        <span className="small muted">This is your deadline to pick the next day's food, so {p.they} can check it on that visit: {clock(arrives)}.</span>
      </div>
      <div className="field">
        <label>Day off</label>
        <div className="chips">
          {DAYS.map(([d, l]) => (
            <Chip key={d} on={off.includes(d)} onClick={() => setOff(toggle(off, d))}>
              {l}
            </Chip>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Meals to cook</label>
        <div className="chips">
          {MEALS.map((m) => (
            <Chip key={m} on={meals.includes(m)} onClick={() => setMeals(toggle(meals, m))}>
              {m[0]!.toUpperCase() + m.slice(1)}
            </Chip>
          ))}
        </div>
      </div>
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy || !name.trim() || (phone.trim() !== "" && phone.replace(/\D/g, "").length < 10) || !meals.length} onClick={submit}>
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
      {confirming && (
        <Sheet onClose={() => setConfirming(false)}>
          <h2>Is this {name.trim() || "your cook"}'s WhatsApp number?</h2>
          <p className="big-number">{shown}</p>
          <p className="muted">Please check it with {p.them}. Sorted only answers messages from this number, so a wrong digit means {p.they} can't use it.</p>
          <button className="btn" onClick={save}>
            Yes, that's right
          </button>
          <button className="btn ghost" onClick={() => setConfirming(false)}>
            Change it
          </button>
        </Sheet>
      )}
    </>
  );
}

function StepCook({ facts }: { facts: HomeFacts }) {
  const nav = useNavigate();
  return (
    <div className="page no-nav">
      <Top back="/setup/1" />
      <Progress step={2} />
      <h2>Your cook</h2>
      <p className="muted">Your cook uses WhatsApp. Nothing to install.</p>
      <CookForm facts={facts} submitLabel="Finish setup" onDone={() => nav("/tour", { replace: true })} />
    </div>
  );
}
