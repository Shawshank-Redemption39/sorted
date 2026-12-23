// What we ate: calories a day per person over the last 7 days, and protein, carbs, fat and
// vegetables against a day's need. Every number is an estimate from Sorted's recipes and how
// many people ate, and the screen says so. Only meals planned in Sorted count.
import { Link } from "react-router-dom";
import { Top } from "../components/ui";
import { useFacts } from "../lib/data";
import { addDays, ist, shortDay } from "../lib/engines";
import { nutritionSummary, useFood, useMealsBetween } from "../lib/food";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";
import { Dock } from "../components/Cutout";
import { Ing } from "../components/Plate";
import "./plan.css";

export function Eaten() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const today = ist(new Date()).date;
  const from = addDays(today, -6);
  const food = useFood(householdId).data;
  const past = useMealsBetween(householdId, from, today).data;
  if (!f || !food || !past) return <div className="page" />;

  const people = f.household.eaters;
  const { days, avg, need, lowProtein, veg, week, which } = nutritionSummary(food, past, people, today);
  const top = Math.max(need.kcal * 1.25, ...days.map((d) => d.kcal));

  return (
    <div className="page eat-page">
      <Top back="/" />
      <header className="plan-head">
        <h1 className="hl-big">What we ate</h1>
        <p className="hl-sub">Calories and protein per person, from the meals planned in Sorted over the last 7 days.</p>
      </header>
      {!days.length ? (
        <>
          <div className="card">
            <h3>Nothing to add up yet</h3>
            <span className="small muted">Once meals planned in Sorted are eaten, this shows calories and protein per person for the last 7 days.</span>
          </div>
          <Dock>
            <Link className="btn" to="/week">
              See this week's food
            </Link>
          </Dock>
        </>
      ) : (
        <>
          <div className="card">
            <span className="label">Calories a day, per person · last 7 days</span>
            <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
              <span className="amount">{avg!.kcal.toLocaleString("en-IN")}</span>
              <span className="small muted">
                average from {which}, goal {need.kcal.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="bars" role="img" aria-label={`Calories per person each day; goal ${need.kcal}`}>
              <div className="goal" style={{ bottom: `${(need.kcal / top) * 100}%` }}>
                <span>Goal</span>
              </div>
              {week.map((d) => {
                const day = days.find((x) => x.date === d);
                return (
                  <div key={d} className="bar-col">
                    <div className={`bar${d === today ? " today" : ""}`} style={{ height: `${day ? Math.max(4, (day.kcal / top) * 100) : 0}%` }} title={day ? `${day.kcal} kcal` : "nothing planned"} />
                    <span className="small muted">{shortDay(d)}</span>
                  </div>
                );
              })}
            </div>
            <span className="small muted">Days with no meal in Sorted show no bar.</span>
          </div>

          <div className="card">
            <span className="label">Balance this week, per person a day</span>
            <Balance name="Protein" value={avg!.protein} need={need.protein} unit="g" warn={lowProtein >= 3 ? `Low on ${lowProtein} days` : null} />
            <Balance name="Carbs" value={avg!.carbs} need={need.carbs} unit="g" />
            <Balance name="Fat" value={avg!.fat} need={need.fat} unit="g" />
            <Balance name="Vegetables" value={veg} need={12} unit="kinds" week />
          </div>

          {lowProtein >= 3 && (
            <>
              <div className="card float">
                <h3>Protein was low on {lowProtein} days</h3>
                <span className="eat-ings" aria-hidden="true">
                  {["toor_dal", "paneer", "rajma", "egg"].map((id) => (
                    <Ing key={id} id={id} name={id} size={60} />
                  ))}
                </span>
                <span className="small">Dal, paneer, chana, rajma or eggs at dinner would fix most of it.</span>
              </div>
              <Dock>
                <Link className="btn" to="/pick?protein=1">
                  Pick a protein dish
                </Link>
              </Dock>
            </>
          )}
        </>
      )}
      <div className="card">
        <span className="label">How Sorted works this out</span>
        <ol className="how">
          <li>
            <b>The recipe.</b> Every dish has its ingredients with amounts for 4 people (rajma: 200 g rajma, 2 onions, 3 tomatoes, about 20 g oil in the tadka), scaled to the {people} people
            who eat at your home. What you leave out is dropped; what you add is counted.
          </li>
          <li>
            <b>What's in each ingredient.</b> Calories, protein, carbs and fat in 100 g of it, from India's food tables (IFCT 2017, ICMR-National Institute of Nutrition).
          </li>
          <li>
            <b>One plate.</b> The whole pot added up, divided by the people eating. A day is every plate of that day's {which}.
          </li>
          <li>
            <b>The goal.</b> A moderately active adult needs about 2,000 kcal and 60 g protein a day (ICMR-NIN 2020). Only {which} planned in Sorted count here, so the goal is their share: about{" "}
            {need.kcal.toLocaleString("en-IN")} kcal and {need.protein} g protein.
          </li>
        </ol>
        <span className="small muted">These are estimates: the real amount depends on your cook's hand and the size of the vegetables. Good for spotting a pattern, like protein running low, not for exact counting. Your own dishes have no amounts, so they are a rougher guess.</span>
      </div>
      <FamilyNav />
    </div>
  );
}

function Balance({ name, value, need, unit, warn, week }: { name: string; value: number; need: number; unit: string; warn?: string | null; week?: boolean }) {
  const pct = Math.min(100, (value / need) * 100);
  return (
    <div className="balance">
      <div className="row between">
        <b>{name}</b>
        <span className="small">
          <b>
            {value} {unit === "kinds" ? "kinds" : unit}
          </b>{" "}
          of {need} {unit === "kinds" ? "kinds" : unit} {week ? "a week" : "a day"}
        </span>
      </div>
      <div className="meter">
        <i className={warn ? "low" : ""} style={{ width: `${pct}%` }} />
      </div>
      {warn && <span className="small warn-line">{warn}</span>}
    </div>
  );
}
