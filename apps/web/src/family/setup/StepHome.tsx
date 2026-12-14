import { useState } from "react";
import { Choice, Stepper } from "../../components/ui";
import type { StepProps } from "./Setup";

export function StepHome({ home, next, busy }: StepProps) {
  const [name, setName] = useState(home.name);
  const [eaters, setEaters] = useState(home.default_eaters);
  const [mode, setMode] = useState(home.cutoff_mode);
  return (
    <>
      <h2>About your home</h2>
      <div className="field">
        <label htmlFor="hn">Home name</label>
        <input id="hn" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="card">
        <div className="row between">
          <div>
            <h3>People eating most days</h3>
            <p className="small muted">You can change it for any meal later.</p>
          </div>
          <Stepper value={eaters} onChange={setEaters} min={1} max={20} />
        </div>
      </div>
      <div className="stack">
        <h3>When should the menu be decided?</h3>
        <p className="small muted">Your cook gets the menu on WhatsApp at this time. Until then anyone at home can change it.</p>
        <Choice on={mode === "same_day"} onClick={() => setMode("same_day")} title="Same day" sub="9:00 AM for lunch, 5:00 PM for dinner" />
        <Choice on={mode === "night_before"} onClick={() => setMode("night_before")} title="The night before" sub="10:00 PM for the next day's meals" />
      </div>
      <div className="bottom-bar">
        <button className="btn" disabled={busy || !name.trim()} onClick={() => next({ name: name.trim(), default_eaters: eaters, cutoff_mode: mode })}>
          Continue
        </button>
      </div>
    </>
  );
}
