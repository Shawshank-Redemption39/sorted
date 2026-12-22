import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Chip, ErrorNote, Sheet, Stepper, Top } from "../components/ui";
import { Plate, tablePhoto } from "../components/Plate";
import { rpc, useCatalog, useFacts, useRefreshFacts } from "../lib/data";
import { clock, fitsDiet, pronouns, type CookGender, type HomeDiet, type HomeFacts, type Meal, type Weekday } from "../lib/engines";
import { SORTED_WHATSAPP, shortHomeName } from "./Tour";
import { useSession } from "../lib/session";
import { dishMatches } from "./Pick";
import { friendlyError } from "../lib/supabase";
import { CookSees, CookVisit, DishesPlan, SetupStory, WhyTwoDays, storySeen } from "./Story";

export function Setup() {
  const { step } = useParams();
  const { householdId } = useSession();
  const facts = useFacts(householdId);
  const [story, setStory] = useState(() => !storySeen());
  if (!facts.data) return null;
  // The story comes once, before the first step, for the person setting the home up.
  if (story && (!step || step === "1") && facts.data.household.setup_step <= 1) return <SetupStory onDone={() => setStory(false)} />;
  if (step === "taste") return <StepTaste facts={facts.data} />;
  if (step === "dishes") return <StepDishes facts={facts.data} />;
  if (step === "link") return <StepLink facts={facts.data} />;
  return step === "2" ? <StepCook facts={facts.data} /> : <StepHome facts={facts.data} />;
}

const STEPS = 5;

function Progress({ step }: { step: number }) {
  return (
    <div className="stack tight">
      <div className="dots" style={{ justifyContent: "flex-start" }}>
        {Array.from({ length: STEPS }, (_, i) => i + 1).map((i) => (
          <span key={i} className={i <= step ? "on" : ""} />
        ))}
      </div>
      <span className="small muted">{step === STEPS ? "Last step" : `Step ${step} of ${STEPS}`}</span>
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
  const [startOver, setStartOver] = useState(false);
  const { signOut } = useSession();
  async function goBackToStart() {
    setBusy(true);
    setError(null);
    try {
      await rpc("leave_home", { p_household: facts.household.id });
      await signOut();
      nav("/", { replace: true });
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await rpc("set_home_details", { p_household: facts.household.id, p_name: name, p_eaters: eaters });
      await refresh();
      nav("/setup/taste");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page no-nav">
      <div className="top">
        <button className="back" aria-label="Back" onClick={() => setStartOver(true)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14.5 5.5 8 12l6.5 6.5" />
          </svg>
        </button>
      </div>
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
      <CookSees word={shortHomeName(name)} eaters={eaters} />
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy || !name.trim()} onClick={save}>
          Next
        </button>
      </div>
      {startOver && (
        <Sheet onClose={() => setStartOver(false)}>
          <h3>Go back to the start?</h3>
          <span className="small muted">This clears {facts.household.name} so you can type your name and the home's name again. You can also just change the home's name on this screen.</span>
          <button className="btn" disabled={busy} onClick={goBackToStart}>
            Go back to the start
          </button>
          <button className="btn secondary" onClick={() => setStartOver(false)}>
            Stay here
          </button>
        </Sheet>
      )}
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
const listMeals = (ms: Meal[]) => {
  const xs = MEALS.filter((m) => ms.includes(m));
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
};
const GENDERS: [CookGender, string][] = [
  [null, "Not said"],
  ["female", "Woman"],
  ["male", "Man"],
];

export function CookForm({ facts, submitLabel, onDone, why }: { facts: HomeFacts; submitLabel: string; onDone: () => void; why?: boolean }) {
  const refresh = useRefreshFacts();
  const [name, setName] = useState(facts.cook?.name ?? "");
  const [phone, setPhone] = useState(facts.cook?.phone?.replace(/^\+91/, "") ?? "");
  const [arrives, setArrives] = useState(facts.schedule?.arrives_at ?? "10:30");
  const [off, setOff] = useState<Weekday[]>(facts.schedule?.days_off ?? ["sun"]);
  // Asked, never assumed: a new cook starts with no meals picked, so a dinner-only home
  // never ends up with lunch it didn't ask for.
  const [meals, setMeals] = useState<Meal[]>(facts.schedule?.meals ?? []);
  const [twice, setTwice] = useState(Boolean(facts.schedule?.second_arrives_at));
  const [second, setSecond] = useState(facts.schedule?.second_arrives_at ?? "18:30");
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
  const both = meals.includes("lunch") && meals.includes("dinner");
  const [movedFrom, setMovedFrom] = useState<string | null>(null);
  function pickMeals(next: Meal[]) {
    setMeals(next);
    // A cook who only makes dinner comes in the evening: a morning time moves to 6:30 PM
    // (and back, if the family changes their mind). The family can still set any time.
    const onlyDinner = next.length === 1 && next[0] === "dinner";
    if (onlyDinner && arrives < "15:00") {
      setMovedFrom(arrives);
      setArrives("18:30");
    } else if (!onlyDinner && movedFrom && arrives === "18:30") {
      setArrives(movedFrom);
      setMovedFrom(null);
    }
  }
  const firstVisit = meals.length === 1 ? `Comes for ${meals[0]} at` : both && twice ? "Comes for lunch at" : "Usually arrives at";
  async function save() {
    setConfirming(false);
    setBusy(true);
    setError(null);
    try {
      await rpc("set_cook", { p_household: facts.household.id, p_name: name, p_phone: phone, p_arrives_at: arrives, p_days_off: off, p_meals: meals });
      await rpc("set_cook_gender", { p_household: facts.household.id, p_gender: gender });
      await rpc("set_cook_second_visit", { p_household: facts.household.id, p_at: twice && both ? second : null });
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
        <span className="small muted">Talk to {p.them} first. Leave this empty for now and add it later in Profile. Sorted only replies when {p.they} write{p.s} to it. It never messages {p.them} first.</span>
      </div>
      <div className="field">
        <label>Which meals does {name.trim() || "your cook"} make?</label>
        <div className="chips">
          {MEALS.map((m) => (
            <Chip key={m} on={meals.includes(m)} onClick={() => pickMeals(toggle(meals, m))}>
              {m[0]!.toUpperCase() + m.slice(1)}
            </Chip>
          ))}
        </div>
        <span className="small muted">{meals.length ? `Sorted plans only ${listMeals(meals)}. Other meals stay off the plan and out of the cook's WhatsApp messages.` : "Tap every meal your cook makes."}</span>
      </div>
      <div className="field">
        <label htmlFor="carr">{firstVisit}</label>
        <input id="carr" className="input" type="time" value={arrives} onChange={(e) => setArrives(e.target.value)} />
        <span className="small muted">On each visit at {clock(arrives)}, {p.they} check{p.s} the kitchen for the next day's food.</span>
      </div>
      {both && (
        <div className="field">
          <label className="row toggle">
            <input type="checkbox" checked={twice} onChange={(e) => setTwice(e.target.checked)} />
            <span className="grow">Comes again for dinner</span>
          </label>
          {twice && <input aria-label="Dinner visit time" className="input" type="time" value={second} onChange={(e) => setSecond(e.target.value)} />}
        </div>
      )}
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
      {why && <WhyTwoDays cook={name} arrives={arrives} off={off} onWa={digits.length === 10} />}
      <ErrorNote error={error} />
      <div className="bottom-bar">
        {!busy && (!name.trim() || !meals.length || (phone.trim() !== "" && phone.replace(/\D/g, "").length < 10)) && (
          <span className="small muted center">
            {!name.trim() ? "Type your cook's name to go on." : !meals.length ? "Tap the meals your cook makes to go on." : "A WhatsApp number has 10 digits. Fix it, or leave it empty for now."}
          </span>
        )}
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
      <Top back="/setup/dishes" />
      <Progress step={4} />
      <h2>Your cook</h2>
      <p className="muted">Your cook uses WhatsApp. Nothing to install.</p>
      <CookForm facts={facts} submitLabel="Next" why onDone={() => nav("/setup/link", { replace: true })} />
    </div>
  );
}

const DIETS: [HomeDiet, string][] = [
  ["veg", "Veg"],
  ["jain", "Jain"],
  ["egg", "Veg + egg"],
  ["nonveg", "Non-veg"],
];

/** Step 2: how the home eats. Sorted only ever suggests dishes that fit. */
function StepTaste({ facts }: { facts: HomeFacts }) {
  const nav = useNavigate();
  const edit = useLocation().search.includes("edit");
  const refresh = useRefreshFacts();
  const [diet, setDiet] = useState<HomeDiet>(facts.household.diet ?? "veg");
  const [noOg, setNoOg] = useState(Boolean(facts.household.no_onion_garlic));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await rpc("set_home_taste", { p_household: facts.household.id, p_diet: diet, p_no_onion_garlic: diet === "jain" || noOg, p_regulars: facts.household.regulars ?? [] });
      await refresh();
      nav(edit ? "/setup/dishes?edit" : "/setup/dishes");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page no-nav">
      <Top back={edit ? "/settings" : "/setup/1"} />
      {!edit && <Progress step={2} />}
      <h2>How does your home eat?</h2>
      <p className="muted">Sorted only suggests dishes that fit.</p>
      <div className="diet-grid" role="radiogroup" aria-label="How your home eats">
        {DIETS.map(([d, l]) => (
          <button key={d} type="button" role="radio" aria-checked={diet === d} className={`dish-tile${diet === d ? " on" : ""}`} onClick={() => setDiet(d)}>
            <Plate name={DIET_DISH[d][0]} id={DIET_DISH[d][1]} size={84} />
            <span className="n">{l}</span>
            <span className="sub">{DIET_SUB[d]}</span>
            {diet === d && <span className="tick" aria-hidden="true">✓</span>}
          </button>
        ))}
      </div>
      {diet !== "jain" && (
        <label className="row toggle">
          <input type="checkbox" checked={noOg} onChange={(e) => setNoOg(e.target.checked)} />
          <span className="grow">No onion or garlic</span>
        </label>
      )}
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy} onClick={save}>
          Next
        </button>
      </div>
    </div>
  );
}

/** A dish that shows each way of eating, on its plate. */
const DIET_DISH: Record<HomeDiet, [string, string]> = { veg: ["Palak paneer", "palak_paneer"], jain: ["Dal tadka", "dal_tadka"], egg: ["Egg curry", "egg_curry"], nonveg: ["Chicken biryani", "chicken_biryani"] };
const DIET_SUB: Record<HomeDiet, string> = { veg: "No egg, meat or fish", jain: "No roots, onion or garlic", egg: "Veg, and eggs too", nonveg: "Chicken, mutton, fish" };

/** Step 3: the 3 to 5 dishes the cook makes often. Sorted suggests from these first. */
function StepDishes({ facts }: { facts: HomeFacts }) {
  const nav = useNavigate();
  const edit = useLocation().search.includes("edit");
  const refresh = useRefreshFacts();
  const catalog = useCatalog();
  const [picked, setPicked] = useState<string[]>(facts.household.regulars ?? []);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const home = { diet: facts.household.diet ?? "veg", no_onion_garlic: Boolean(facts.household.no_onion_garlic) };
  const dishes = useMemo(
    () =>
      (catalog.data?.dishes ?? []).filter(
        (d) => d.dish_id && d.diet && (d.meals.includes("lunch") || d.meals.includes("dinner")) && !(d.tags ?? []).includes("side") && fitsDiet({ diet: d.diet, jain_safe: Boolean(d.jain_safe), has_onion_garlic: Boolean(d.has_onion_garlic) }, home),
      )
        // Everyday favourites (the ones with photos) first, then the rest A to Z.
        .sort((a, b) => Number(Boolean(tablePhoto(b.name, b.dish_id))) - Number(Boolean(tablePhoto(a.name, a.dish_id)))),
    [catalog.data, home.diet, home.no_onion_garlic],
  );
  // While searching, dishes already picked stay in the list, so a tick is never hidden.
  const shown = search.trim() ? dishes.filter((d) => picked.includes(d.dish_id!) || dishMatches(d, search)) : dishes;
  const [full, setFull] = useState(false);
  const toggle = (id: string) => {
    setFull(!picked.includes(id) && picked.length >= 5);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 5 ? p : [...p, id]));
  };
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await rpc("set_home_taste", { p_household: facts.household.id, p_diet: home.diet, p_no_onion_garlic: home.no_onion_garlic, p_regulars: picked });
      await refresh();
      nav(edit ? "/settings" : "/setup/2");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page no-nav">
      <Top back={edit ? "/setup/taste?edit" : "/setup/taste"} />
      {!edit && <Progress step={3} />}
      <h2>Which dishes does your cook make often?</h2>
      <p className="muted">Pick 3 to 5. Sorted suggests these, and sometimes something new.</p>
      <input className="input search" type="search" placeholder="Search dishes (rajma, paneer, chawal…)" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search dishes" />
      {search && !shown.length && <p className="small muted">No dish matches "{search}". Try another word, like paneer or aloo.</p>}
      <div className="dish-grid">
        {shown.map((d) => {
          const on = picked.includes(d.dish_id!);
          return (
            <button key={d.key} className={`dish-tile${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(d.dish_id!)}>
              <Plate name={d.name} id={d.dish_id} size={72} />
              <span className="n">{d.name}</span>
              {on && <span className="tick" aria-hidden="true">✓</span>}
            </button>
          );
        })}
      </div>
      {!edit && picked.length > 0 && <DishesPlan names={picked.map((id) => dishes.find((d) => d.dish_id === id)?.name ?? "").filter(Boolean)} />}
      <ErrorNote error={error} />
      <div className="bottom-bar">
        <span className={`small center ${full ? "warn-line" : "muted"}`}>{full ? "That's 5. Take one off to pick another." : picked.length < 3 ? `${picked.length} of 5 picked · pick at least 3` : `${picked.length} of 5 picked`}</span>
        <button className="btn" disabled={busy || picked.length < 3} onClick={save}>
          Next
        </button>
      </div>
    </div>
  );
}

/** After the cook is saved: send the cook the link now, or later from Today or Profile. */
function StepLink({ facts }: { facts: HomeFacts }) {
  const nav = useNavigate();
  const cook = facts.cook?.name ?? "your cook";
  const text = cookInviteText(facts);
  const to = facts.cook?.phone?.replace(/\D/g, "") ?? "";
  const done = () => nav("/tour", { replace: true });
  return (
    <div className="page no-nav">
      <Top back="/setup/2" />
      <Progress step={5} />
      <h2>Send {cook} the link</h2>
      <p className="muted">One tap opens WhatsApp with a short, polite message. {cook} taps the link inside and presses send. That's all.</p>
      <CookVisit cook={cook === "your cook" ? "Your cook" : cook} word={shortHomeName(facts.household.name)} />
      {text ? <div className="script">{text}</div> : <div className="note">Sorted's WhatsApp number isn't set in this copy of the app yet.</div>}
      {text && !to && (
        <div className="note">
          No WhatsApp number is saved for {cook}, so WhatsApp will ask who to send it to. <Link to="/setup/2">Add {cook}'s number</Link> to send it straight to {cook}.
        </div>
      )}
      <div className="bottom-bar">
        {text && (
          <a className="btn" href={`https://wa.me/${to}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" onClick={() => { localStorage.setItem(cookLinkSentKey(facts.household.id), "1"); setTimeout(done, 400); }}>
            Send on WhatsApp
          </a>
        )}
        <button className={text ? "btn ghost" : "btn"} onClick={done}>
          {text ? "Send link later" : "Continue"}
        </button>
      </div>
    </div>
  );
}

/** Remembers on this phone that the cook was sent the link, so Today doesn't ask again. */
export const cookLinkSentKey = (home: string) => `sorted-cook-link-sent-${home}`;

/** The message a family sends its cook: polite, Hinglish, names the home, with the bot link. */
export function cookInviteText(facts: HomeFacts): string | null {
  if (!SORTED_WHATSAPP) return null;
  const word = shortHomeName(facts.household.name);
  const link = `https://wa.me/${SORTED_WHATSAPP}?text=${encodeURIComponent(word)}`;
  return `Namaste ${facts.cook?.name ?? ""} ji! ${facts.household.name} ki taraf se. Hum khane ke liye Sorted use kar rahe hain. Ghar aane par yeh link dabaiye aur message bhej dijiye, aaj ka menu aa jayega: ${link}`.replace("Namaste  ji", "Namaste ji");
}
