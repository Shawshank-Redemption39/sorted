// At home: what Sorted can honestly say is in the kitchen, and where it heard it. It fills itself in
// from the list, the orders and the cooking; a wrong line is put right with one tap.
import { Top, useToast } from "../components/ui";
import { useCatalog, useFacts, useKitchen } from "../lib/data";
import { kitchenLines, type KitchenLine } from "../lib/engines";
import { useKitchenSay } from "../lib/kitchenSay";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";
import { Photo } from "./groceries/parts";
import "./groceries.css";

const GROUPS = ["Ran out", "Running low", "Needed soon", "Have", "Not sure"] as const;
type Group = (typeof GROUPS)[number];
const GROUP: Record<KitchenLine["status"], Group> = { out: "Ran out", needed: "Needed soon", low: "Running low", have: "Have", not_sure: "Not sure" };

export function AtHome() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const kitchen = useKitchen(householdId, true);
  const items = useCatalog().data?.items;
  const toast = useToast();
  const { said, say } = useKitchenSay(householdId!, (why) => toast.show({ text: why }));
  if (!f) return <div className="page tab" />;
  const lines = kitchen.data ? kitchenLines(f, kitchen.data, new Date()) : [];
  const groupOf = (l: KitchenLine): Group => (said[l.key] ? (said[l.key] === "out" ? "Ran out" : "Have") : GROUP[l.status]);
  return (
    <div className="page tab">
      <Top back="/groceries" title="At home" />
      <p className="g-note">Fills itself from your orders, the meals cooked and what {f.cook?.name ?? "your cook"} tells us.</p>
      {!lines.length && <p className="g-note g-none">{kitchen.isPending ? "Looking…" : kitchen.isError ? "Couldn't load this. Try again in a minute." : "Nothing yet. Pick a few meals and this fills in."}</p>}
      {GROUPS.map((g) => {
        const rows = lines.filter((l) => groupOf(l) === g);
        if (!rows.length) return null;
        const item = (l: KitchenLine) => items?.find((i) => i.id === l.key);
        const btn = (l: KitchenLine, what: "out" | "have", words: string) => (
          <button className="tab-link" disabled={!items} onClick={() => say({ key: l.key, item_id: item(l)?.id ?? null, name: l.name }, what)} aria-label={`${l.name}: ${words}`}>
            {words}
          </button>
        );
        return (
          <section key={g}>
            <div className="tab-sec">
              <h2>{g}</h2>
            </div>
            {rows.map((l) => (
              <div key={l.key} className="g-row">
                <span className="g-ph">
                  <Photo item_id={l.key} shelf={item(l)?.shelf} />
                </span>
                <span className="g-t">
                  <b>{l.name}</b>
                  <span className="wrap">{l.source}</span>
                </span>
                {g !== "Have" && btn(l, "have", "We have it")}
                {(g === "Have" || g === "Not sure") && btn(l, "out", "Finished")}
              </div>
            ))}
          </section>
        );
      })}
      {toast.node}
      <FamilyNav />
    </div>
  );
}
