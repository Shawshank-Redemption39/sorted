import { useMemo, useState } from "react";
import { Chip, LevelPicker, Stepper } from "../../components/ui";
import { rpc, useInvalidate, useItems } from "../../lib/data";
import { KITCHEN_GROUPS, draftToChange, itemSuitsHome, todayIST, type Draft } from "../../lib/kitchen";
import { friendlyError } from "../../lib/supabase";
import type { StepProps } from "./Setup";

export function StepKitchen({ home, next, busy }: StepProps) {
  const items = useItems();
  const invalidate = useInvalidate();
  const [tab, setTab] = useState(KITCHEN_GROUPS[0]!.id);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const group = KITCHEN_GROUPS.find((g) => g.id === tab)!;
  const shown = useMemo(
    () => (items.data ?? []).filter((i) => group.shelves.includes(i.shelf) && itemSuitsHome(i, home.avoid, home.avoid_items)),
    [items.data, group, home.avoid, home.avoid_items],
  );
  const count = Object.keys(drafts).length;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const byId = new Map((items.data ?? []).map((i) => [i.id, i]));
      const today = todayIST();
      const changes = Object.entries(drafts).map(([id, d]) => draftToChange(id, d, byId.get(id)?.freshness ?? "long", today));
      if (changes.length) await rpc("record_stock_changes", { p_household: home.id, p_reason: "setup", p_changes: changes });
      await invalidate("stock", "changes");
      await next();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h2>What's in your kitchen?</h2>
      <p className="muted">Tap what you have. A rough idea is enough: Sorted and your cook keep it right from here.</p>
      <div className="tabs">
        {KITCHEN_GROUPS.map((g) => (
          <Chip key={g.id} on={g.id === tab} onClick={() => setTab(g.id)}>
            {g.label}
          </Chip>
        ))}
      </div>
      <div className="card flat">
        {items.isLoading && <div className="list-row muted">Loading…</div>}
        {shown.map((i) => {
          const d = drafts[i.id];
          return (
            <div key={i.id} className="list-row" style={{ cursor: "default", flexDirection: i.tracked_as === "level" ? "column" : "row", alignItems: i.tracked_as === "level" ? "stretch" : "center" }}>
              <div className="grow">
                <div className="title">{i.name}</div>
                {i.tracked_as === "count" && <div className="sub">{i.unit}</div>}
              </div>
              {i.tracked_as === "count" ? (
                <Stepper value={d && "count" in d ? d.count : 0} max={99} step={i.unit === "kg" || i.unit === "litre" ? 0.5 : 1} onChange={(n) => setDrafts({ ...drafts, [i.id]: { count: n } })} />
              ) : (
                <LevelPicker value={d && "level" in d ? d.level : null} onChange={(l) => setDrafts({ ...drafts, [i.id]: { level: l } })} />
              )}
            </div>
          );
        })}
      </div>
      {error && <div className="error">{error}</div>}
      <div className="bottom-bar">
        <button className="btn" disabled={busy || saving} onClick={save}>
          {saving ? "Saving…" : count ? `Save ${count} items and continue` : "Skip for now"}
        </button>
      </div>
    </>
  );
}
