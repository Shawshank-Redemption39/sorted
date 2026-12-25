// At home: what Sorted can honestly say is in the kitchen, and where it heard it. It fills itself in
// from the list, the orders and the cooking; a wrong line is put right with one tap.
import { StackRow } from "../components/Cutout";
import { Top, useToast } from "../components/ui";
import { useCatalog, useFacts, useKitchen } from "../lib/data";
import { kitchenLines, type KitchenLine } from "../lib/engines";
import { useKitchenSay } from "../lib/kitchenSay";
import { useSession } from "../lib/session";
import "./shop.css";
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
  if (!f) return <div className="page" />;
  const lines = kitchen.data ? kitchenLines(f, kitchen.data, new Date()) : [];
  const groupOf = (l: KitchenLine): Group => (said[l.key] ? (said[l.key] === "out" ? "Ran out" : "Have") : GROUP[l.status]);
  return (
    <div className="page no-nav shop-page">
      <Top back="/groceries" />
      <header className="page-head">
        <h1 className="hl-big">At home</h1>
        <p className="hl-sub">Fills itself from your orders, the meals cooked and what {f.cook?.name ?? "your cook"} tells us.</p>
      </header>
      {!lines.length && <p className="g-note g-none">{kitchen.isPending ? "Looking…" : kitchen.isError ? "Couldn't load this. Try again in a minute." : "Nothing yet. Pick a few meals and this fills in."}</p>}
      {GROUPS.map((g) => {
        const rows = lines.filter((l) => groupOf(l) === g);
        if (!rows.length) return null;
        const item = (l: KitchenLine) => items?.find((i) => i.id === l.key);
        const btn = (l: KitchenLine, what: "out" | "have", words: string) => (
          <button className="mini" disabled={!items} onClick={() => say({ key: l.key, item_id: item(l)?.id ?? null, name: l.name }, what)} aria-label={`${l.name}: ${words}`}>
            {words}
          </button>
        );
        return (
          <section key={g}>
            <div className="tab-sec">
              <h2>{g}</h2>
            </div>
            <div className="stack-list need-list">
              {rows.map((l) => (
                <StackRow
                  key={l.key}
                  id={l.key}
                  name={l.name}
                  amt={l.source}
                  side={
                    <>
                      {g !== "Have" && btn(l, "have", "We have it")}
                      {(g === "Have" || g === "Not sure") && btn(l, "out", "Finished")}
                    </>
                  }
                />
              ))}
            </div>
          </section>
        );
      })}
      {toast.node}
    </div>
  );
}
