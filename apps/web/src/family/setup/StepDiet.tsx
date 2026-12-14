import { useState } from "react";
import { Chip, Choice } from "../../components/ui";
import type { StepProps } from "./Setup";
import type { Household } from "../../lib/engines";

type Diet = "veg" | "veg_egg" | "jain" | "nonveg";
const DIET_AVOID: Record<Diet, string[]> = {
  veg: ["vegetarian"],
  veg_egg: ["vegetarian", "eggetarian_ok"],
  jain: ["jain", "vegetarian"],
  nonveg: [],
};
const ITEM_EXTRAS: { id: string; label: string }[] = [
  { id: "mushroom", label: "Mushroom" },
  { id: "brinjal", label: "Brinjal" },
  { id: "bitter_gourd", label: "Karela" },
  { id: "peanuts", label: "Peanuts" },
  { id: "maida", label: "Maida" },
];
const DAYS = [
  ["mon", "Mon"],
  ["tue", "Tue"],
  ["wed", "Wed"],
  ["thu", "Thu"],
  ["fri", "Fri"],
  ["sat", "Sat"],
  ["sun", "Sun"],
] as const;

function dietOf(avoid: string[]): Diet {
  if (avoid.includes("jain")) return "jain";
  if (avoid.includes("vegetarian")) return avoid.includes("eggetarian_ok") ? "veg_egg" : "veg";
  return "nonveg";
}

export function StepDiet({ home, next, busy }: StepProps) {
  const [diet, setDiet] = useState<Diet>(home.avoid.length ? dietOf(home.avoid) : "veg");
  const [noOnion, setNoOnion] = useState(home.avoid.includes("no_onion_garlic"));
  const [items, setItems] = useState<string[]>(home.avoid_items);
  const [offDays, setOffDays] = useState<string[]>(home.nonveg_off_days);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  function save() {
    const avoid = [...DIET_AVOID[diet]];
    if (noOnion && diet !== "jain") avoid.push("no_onion_garlic");
    return next({
      avoid: avoid as Household["avoid"],
      avoid_items: items,
      nonveg_off_days: (diet === "nonveg" || diet === "veg_egg" ? offDays : []) as Household["nonveg_off_days"],
    });
  }

  return (
    <>
      <h2>What does your home eat?</h2>
      <p className="muted">Sorted never suggests anything that breaks these rules.</p>
      <div className="stack">
        <Choice on={diet === "veg"} onClick={() => setDiet("veg")} title="Vegetarian" sub="No meat, fish or eggs" />
        <Choice on={diet === "veg_egg"} onClick={() => setDiet("veg_egg")} title="Vegetarian, eggs are okay" />
        <Choice on={diet === "jain"} onClick={() => setDiet("jain")} title="Jain" sub="No onion, garlic, potato or other root vegetables" />
        <Choice on={diet === "nonveg"} onClick={() => setDiet("nonveg")} title="Non-vegetarian" />
      </div>
      <div className="stack">
        <h3>Anything else to leave out?</h3>
        <div className="wrap">
          {diet !== "jain" && (
            <Chip soft on={noOnion} onClick={() => setNoOnion(!noOnion)}>
              Onion and garlic
            </Chip>
          )}
          {ITEM_EXTRAS.map((x) => (
            <Chip soft key={x.id} on={items.includes(x.id)} onClick={() => setItems(toggle(items, x.id))}>
              {x.label}
            </Chip>
          ))}
        </div>
      </div>
      {(diet === "nonveg" || diet === "veg_egg") && (
        <div className="stack">
          <h3>Days with no {diet === "nonveg" ? "non-veg" : "eggs"}</h3>
          <div className="wrap">
            {DAYS.map(([d, l]) => (
              <Chip small soft key={d} on={offDays.includes(d)} onClick={() => setOffDays(toggle(offDays, d))}>
                {l}
              </Chip>
            ))}
          </div>
        </div>
      )}
      <div className="bottom-bar">
        <button className="btn" disabled={busy} onClick={save}>
          Continue
        </button>
      </div>
    </>
  );
}
