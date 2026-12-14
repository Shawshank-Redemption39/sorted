// The Sunday "still have these?" check: the items nobody has looked at for the longest.
// Each one is confirmed as it is or set to what is really there. Takes about a minute.
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ErrorNote, LevelPicker, Spinner, Stepper, Top } from "../../components/ui";
import { rpc, useInvalidate, useItems, useStock } from "../../lib/data";
import { LEVEL_TO_GAUGE, viewStock, weeklyCheckItems, type Level } from "../../lib/engines";
import { useSession } from "../../lib/session";
import { friendlyError } from "../../lib/supabase";

type Answer = { count: number } | { level: Level };

export function WeeklyCheck() {
  const { home } = useSession();
  const items = useItems();
  const stock = useStock(home?.id);
  const invalidate = useInvalidate();
  const navigate = useNavigate();
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Picked once when the page opens, so the list doesn't shift while people answer.
  const ids = useMemo(() => (stock.data ? weeklyCheckItems(stock.data, 10) : []), [stock.data === undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!home) return null;
  if (!items.data || !stock.data) return <Spinner />;
  const byId = new Map(items.data.map((i) => [i.id, i]));
  const rows = new Map(stock.data.map((r) => [r.item_id, r]));
  const now = new Date();

  const lines = ids.flatMap((id) => {
    const item = byId.get(id);
    const row = rows.get(id);
    if (!item || !row) return [];
    const view = viewStock(row, item, now);
    const current: Answer = item.tracked_as === "count" ? { count: Math.round(view.count ?? 0) } : { level: view.level };
    return [{ item, current }];
  });

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const changes = lines.map(({ item, current }) => {
        const a = answers[item.id] ?? current;
        return "count" in a ? { item: item.id, set_count: a.count } : { item: item.id, set_gauge: LEVEL_TO_GAUGE[a.level] };
      });
      await rpc("record_stock_changes", { p_household: home!.id, p_reason: "weekly_check", p_changes: changes });
      await invalidate("stock", "changes");
      navigate("/kitchen");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page no-nav">
      <Top title="Quick kitchen check" back="/" />
      <p className="muted" style={{ margin: 0 }}>
        These are the things we're least sure about. Leave the ones that are right, fix the rest.
      </p>
      {lines.length === 0 && <p className="small muted">Nothing to check. Your kitchen is up to date.</p>}
      {lines.map(({ item, current }) => {
        const a = answers[item.id] ?? current;
        const changed = Boolean(answers[item.id]);
        return (
          <div key={item.id} className="card" style={{ gap: 10 }}>
            <div className="row between">
              <strong>{item.name}</strong>
              {changed && <span className="pill grey">Changed</span>}
            </div>
            {"count" in a ? (
              <Stepper value={a.count} onChange={(n) => setAnswers({ ...answers, [item.id]: { count: n } })} />
            ) : (
              <LevelPicker value={a.level} onChange={(l) => setAnswers({ ...answers, [item.id]: { level: l } })} />
            )}
          </div>
        );
      })}
      <ErrorNote error={error} />
      {lines.length > 0 && (
        <div className="bottom-bar">
          <button className="btn" disabled={busy} onClick={save}>
            {Object.keys(answers).length ? "Save" : "All still right"}
          </button>
        </div>
      )}
    </div>
  );
}
