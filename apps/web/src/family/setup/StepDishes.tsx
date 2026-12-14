import { useMemo, useState } from "react";
import { Chip } from "../../components/ui";
import { CUISINE_LABEL, useDishes } from "../../lib/data";
import type { StepProps } from "./Setup";
import type { Household } from "../../lib/engines";

const CUISINES = ["north_indian", "south_indian", "gujarati", "maharashtrian", "bengali"];

export function StepDishes({ home, next, busy }: StepProps) {
  const dishes = useDishes();
  const [cuisines, setCuisines] = useState<string[]>(home.cuisines.length ? home.cuisines : ["north_indian"]);
  const [picked, setPicked] = useState<string[]>(home.usual_dishes);
  const shown = useMemo(
    () => (dishes.data ?? []).filter((d) => cuisines.includes(d.cuisine) || d.cuisine === "basics"),
    [dishes.data, cuisines],
  );
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <>
      <h2>What do you usually eat?</h2>
      <p className="muted">Pick the food you grew up with, then tick the dishes that are made at home often. Sorted suggests from these first.</p>
      <div className="wrap">
        {CUISINES.map((c) => (
          <Chip key={c} on={cuisines.includes(c)} onClick={() => setCuisines(toggle(cuisines, c))}>
            {CUISINE_LABEL[c]}
          </Chip>
        ))}
      </div>
      <div className="row between">
        <h3>Your usual dishes</h3>
        <span className={`pill${picked.length >= 15 ? "" : " grey"}`}>{picked.length} ticked</span>
      </div>
      <p className="small muted">Aim for 15 to 20. You can add more any time.</p>
      <div className="card flat">
        {dishes.isLoading && <div className="list-row muted">Loading dishes…</div>}
        {shown.map((d) => {
          const on = picked.includes(d.id);
          return (
            <button key={d.id} type="button" className="dish-row" onClick={() => setPicked(toggle(picked, d.id))} aria-pressed={on}>
              <span className={`tick${on ? " on" : ""}`}>{on ? "✓" : ""}</span>
              <span className="grow">
                <div style={{ fontWeight: 700 }}>{d.name}</div>
                <div className="small muted">
                  {d.name_hi ? `${d.name_hi} · ` : ""}
                  {CUISINE_LABEL[d.cuisine]}
                </div>
              </span>
            </button>
          );
        })}
      </div>
      <div className="bottom-bar">
        <button className="btn" disabled={busy || cuisines.length === 0} onClick={() => next({ cuisines: cuisines as Household["cuisines"], usual_dishes: picked.filter((id) => shown.some((d) => d.id === id)) })}>
          Continue{picked.length ? ` with ${picked.length} dishes` : ""}
        </button>
      </div>
    </>
  );
}
