// The shopping list on its own, for whoever goes to the shop: tick what was bought, or send the list
// to someone. Adding is the search on Groceries.
import { useRef, useState } from "react";
import { RowLink, Top, useToast } from "../components/ui";
import { rpc, useCatalog, useFacts, useRefreshFacts, useRefreshKitchen } from "../lib/data";
import { dayLabel, ist, type ListRow } from "../lib/engines";
import { useSession } from "../lib/session";
import { friendlyError } from "../lib/supabase";
import { FamilyNav } from "./common";
import { Photo } from "./groceries/parts";
import "./groceries.css";

const plain = (name: string) => name.replace(/ \((?!\d).*\)$/, ""); // "Potato (2 kg)" keeps its amount

export function List() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const items = useCatalog().data?.items;
  const refresh = useRefreshFacts();
  const refreshKitchen = useRefreshKitchen();
  const toast = useToast();
  const turn = useRef<Promise<unknown>>(Promise.resolve()); // Undo waits until the tick is saved
  // Ticked a moment ago: moves at once, and back with a word when it couldn't be saved.
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  if (!f) return <div className="page tab" />;
  const today = ist(new Date()).date;
  const isBought = (r: ListRow) => ticked[r.id] ?? Boolean(r.bought_at);
  const open = f.list.filter((r) => !isBought(r));
  const bought = f.list.filter(isBought).sort((a, b) => (b.bought_at ?? "9").localeCompare(a.bought_at ?? "9"));

  const mark = async (r: ListRow, yes: boolean) => {
    setTicked((t) => ({ ...t, [r.id]: yes }));
    if (yes) toast.show({ text: `${plain(r.name)} bought`, action: { label: "Undo", run: () => void mark(r, false) } });
    const save = turn.current.then(() => rpc(yes ? "mark_bought" : "unmark_bought", { p_row: r.id }));
    turn.current = save.catch(() => {});
    try {
      await save;
      void refreshKitchen();
      await refresh();
    } catch (e) {
      toast.show({ text: friendlyError(e) });
    }
    // Ticked again meanwhile: that tap says how it is.
    setTicked((t) => (t[r.id] === yes ? (({ [r.id]: _done, ...rest }) => rest)(t) : t));
  };
  const text = open.map((r) => `• ${r.name}${r.status === "low" ? " (running low)" : ""}`).join("\n");
  const row = (r: ListRow, sub: string, yes: boolean) => (
    <div key={r.id} className="g-row">
      <span className={`g-ph${yes ? "" : " dim"}`}>
        <Photo item_id={r.item_id} shelf={items?.find((i) => i.id === r.item_id)?.shelf} />
      </span>
      <span className="g-t">
        <b>{plain(r.name)}</b>
        <span className="wrap">{sub}</span>
      </span>
      <button className="tab-link" onClick={() => void mark(r, yes)} aria-label={`${plain(r.name)}: ${yes ? "bought" : "undo"}`}>
        {yes ? "Bought" : "Undo"}
      </button>
    </div>
  );

  return (
    <div className="page tab">
      <Top back="/groceries" title="Shopping list" />
      {!open.length && <p className="g-note g-none">Nothing to buy. When {f.cook?.name ?? "your cook"} says something is missing, it shows up here the same minute.</p>}
      <div>{open.map((r) => row(r, why(r, today), true))}</div>
      <RowLink title="Add something" sub="One thing, or a whole list at once" to="/groceries?find=1" />
      {open.length > 0 && (
        <div className="g-send">
          <a className="g-big" href={`https://wa.me/?text=${encodeURIComponent(`To buy:\n${text}`)}`} target="_blank" rel="noreferrer">
            Send on WhatsApp
          </a>
          <button className="tab-link" onClick={() => navigator.clipboard?.writeText(text).then(() => toast.show({ text: "List copied" }))}>
            Copy
          </button>
        </div>
      )}
      {bought.length > 0 && (
        <>
          <div className="tab-sec">
            <h2>Bought lately</h2>
          </div>
          <div>{bought.map((r) => row(r, r.bought_by ? `by ${r.bought_by}` : "just now", false))}</div>
        </>
      )}
      {toast.node}
      <FamilyNav />
    </div>
  );
}

function why(r: ListRow, today: string): string {
  const who = r.source === "cook" ? `${r.added_by ?? "Your cook"} says ${r.status === "low" ? "it is running low" : "it ran out"}` : `Added by ${r.added_by ?? "family"}`;
  if (!r.for_date) return who;
  const day = dayLabel(r.for_date, today);
  return `${who}, for ${day === "Today" ? "today" : day === "Tomorrow" ? "tomorrow" : day}'s ${r.for_meals.length && r.for_meals.length < 3 ? r.for_meals.join(" and ") : "food"}`;
}
