import { useMemo, useState } from "react";
import { BottomNav, Chip, LEVEL_LABEL, LevelPicker, Sheet, Stepper, Top, useToast } from "../../components/ui";
import { REASON_LABEL, rpc, useChanges, useInvalidate, useItems, useStock } from "../../lib/data";
import { LEVEL_TO_GAUGE, gaugeToLevel, normalizeName, viewStock, type Level, type StockRow, type StockView } from "../../lib/engines";
import { KITCHEN_GROUPS, itemSuitsHome, todayIST } from "../../lib/kitchen";
import { useSession } from "../../lib/session";
import { friendlyError } from "../../lib/supabase";
import { ago } from "../../lib/time";
import type { ItemRow, StockChangeRow } from "../../lib/types";

const LEVEL_ORDER: Record<Level, number> = { out: 0, running_out: 1, some: 2, plenty: 3 };
const FRESH_LABEL: Record<string, string> = { use_soon: "Use soon", probably_spoiled: "May have spoiled" };

interface Line {
  item: ItemRow;
  row: StockRow | null;
  view: StockView | null;
}

export function Kitchen() {
  const { home, active } = useSession();
  const items = useItems();
  const stock = useStock(home?.id);
  const recent = useChanges(home?.id);
  const invalidate = useInvalidate();
  const toast = useToast();
  const [tab, setTab] = useState<string>("low");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const lines = useMemo<Line[]>(() => {
    if (!items.data || !home) return [];
    const rows = new Map((stock.data ?? []).map((r) => [r.item_id, r]));
    const now = new Date();
    return items.data
      .filter((i) => itemSuitsHome(i, home.avoid, home.avoid_items))
      .map((item) => {
        const row = rows.get(item.id) ?? null;
        return { item, row, view: row ? viewStock(row, item, now) : null };
      });
  }, [items.data, stock.data, home]);

  const q = normalizeName(search.trim());
  const shown = useMemo(() => {
    let list: Line[];
    if (q) {
      list = lines.filter((l) => [l.item.name, ...l.item.names].some((n) => normalizeName(n).includes(q)));
    } else if (tab === "low") {
      list = lines.filter((l) => l.view && (l.view.level === "out" || l.view.level === "running_out" || l.view.freshness === "use_soon" || l.view.freshness === "probably_spoiled"));
    } else {
      const g = KITCHEN_GROUPS.find((x) => x.id === tab)!;
      list = lines.filter((l) => g.shelves.includes(l.item.shelf) && l.row);
    }
    return [...list].sort((a, b) => (a.view ? LEVEL_ORDER[a.view.level] : 9) - (b.view ? LEVEL_ORDER[b.view.level] : 9) || a.item.name.localeCompare(b.item.name));
  }, [lines, q, tab]);

  const lowCount = lines.filter((l) => l.view && (l.view.level === "out" || l.view.level === "running_out")).length;
  const openLine = open ? lines.find((l) => l.item.id === open) ?? null : null;
  const itemName = (id: string) => items.data?.find((i) => i.id === id)?.name ?? id;

  async function undo(changeId: string) {
    try {
      await rpc("undo_stock_change", { p_change_id: changeId });
      await invalidate("stock", "changes");
      toast.show({ text: "Undone" });
    } catch (e) {
      toast.show({ text: friendlyError(e) });
    }
  }

  async function changed(id: string, text: string) {
    await invalidate("stock", "changes");
    toast.show({ text, action: { label: "Undo", run: () => undo(id) } });
  }

  if (!home || !active) return null;
  return (
    <div className="page">
      <Top title="Kitchen" />
      <input className="input" placeholder="Search: tamatar, atta, paneer…" value={search} onChange={(e) => setSearch(e.target.value)} />
      {!q && (
        <div className="tabs">
          <Chip on={tab === "low"} onClick={() => setTab("low")}>
            Running low{lowCount ? ` · ${lowCount}` : ""}
          </Chip>
          {KITCHEN_GROUPS.map((g) => (
            <Chip key={g.id} on={tab === g.id} onClick={() => setTab(g.id)}>
              {g.label}
            </Chip>
          ))}
        </div>
      )}
      <div className="card flat">
        {(items.isLoading || stock.isLoading) && <div className="list-row muted">Loading…</div>}
        {!items.isLoading && !stock.isLoading && shown.length === 0 && (
          <div className="list-row muted" style={{ cursor: "default" }}>
            {q ? "Nothing by that name." : tab === "low" ? "Nothing is running low. 🎉" : "Nothing here yet. Search above to add items."}
          </div>
        )}
        {shown.map((l) => (
          <button key={l.item.id} className="list-row" onClick={() => setOpen(l.item.id)}>
            <div className="grow">
              <div className="title">{l.item.name}</div>
              <div className="sub">
                {l.view?.count != null ? `${l.view.estimated ? "about " : ""}${l.view.count} ${l.item.unit}` : l.row ? "" : "Not in your kitchen list"}
                {l.row?.last_confirmed_at ? `${l.view?.count != null ? " · " : ""}checked ${ago(l.row.last_confirmed_at)}` : ""}
              </div>
            </div>
            {l.view && FRESH_LABEL[l.view.freshness] && <span className={`pill ${l.view.freshness}`}>{FRESH_LABEL[l.view.freshness]}</span>}
            {l.view ? <span className={`pill ${l.view.level}`}>{LEVEL_LABEL[l.view.level]}</span> : <span className="pill grey">Add</span>}
          </button>
        ))}
      </div>

      <div className="section-title">Recent changes</div>
      <div className="card">
        {(recent.data ?? []).length === 0 && <p className="small muted">Changes by you, your family and your cook show up here.</p>}
        <div>
          {(recent.data ?? []).slice(0, 12).map((c) => (
            <HistoryRow key={c.id} c={c} name={itemName(c.item_id)} canUndo={isLatestFor(c, recent.data ?? [])} onUndo={() => undo(c.id)} />
          ))}
        </div>
      </div>

      {openLine && <ItemSheet line={openLine} homeId={home.id} onClose={() => setOpen(null)} onChanged={changed} onUndo={undo} />}
      {toast.node}
      <BottomNav />
    </div>
  );
}

function isLatestFor(c: StockChangeRow, all: StockChangeRow[]): boolean {
  if (c.undone_by || c.reason === "undo") return false;
  return all.find((x) => x.item_id === c.item_id)?.id === c.id;
}

function describe(c: StockChangeRow): string {
  const after = c.count_after != null ? `${c.count_after}` : c.gauge_after != null ? LEVEL_LABEL[gaugeToLevel(c.gauge_after)] : "";
  return `${REASON_LABEL[c.reason] ?? c.reason}${after ? ` → ${after}` : ""}`;
}

function HistoryRow({ c, name, canUndo, onUndo }: { c: StockChangeRow; name?: string; canUndo: boolean; onUndo: () => void }) {
  return (
    <div className={`history-row${c.undone_by ? " undone" : ""}`}>
      <div className="grow">
        <div>
          {name && <b>{name}: </b>}
          {describe(c)}
          {c.note ? <span className="muted"> · {c.note}</span> : null}
        </div>
        <div className="when">
          {c.by_name ?? "Sorted"} · {ago(c.created_at)}
        </div>
      </div>
      {canUndo && (
        <button className="btn ghost small" onClick={onUndo}>
          Undo
        </button>
      )}
    </div>
  );
}

function ItemSheet({ line, homeId, onClose, onChanged, onUndo }: { line: Line; homeId: string; onClose: () => void; onChanged: (id: string, text: string) => Promise<void>; onUndo: (id: string) => Promise<void> }) {
  const { item, view } = line;
  const history = useChanges(homeId, item.id);
  const isCount = item.tracked_as === "count";
  const [count, setCount] = useState<number>(view?.count ?? 0);
  const [level, setLevel] = useState<Level | null>(view?.level ?? null);
  const [boughtQty, setBoughtQty] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fresh = item.freshness !== "long" ? todayIST() : null;

  async function send(args: Record<string, unknown>, text: string) {
    setBusy(true);
    setError(null);
    try {
      const id = await rpc<string>("record_stock_change", { p_household: homeId, p_item: item.id, ...args });
      await onChanged(id, text);
      onClose();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    isCount
      ? send({ p_reason: "family_edit", p_set_count: count }, `${item.name}: ${count} ${item.unit}`)
      : level && send({ p_reason: "family_edit", p_set_gauge: LEVEL_TO_GAUGE[level] }, `${item.name}: ${LEVEL_LABEL[level]}`);
  const bought = () =>
    isCount
      ? // Add to what is there now (after daily use), not to the last checked number.
        send({ p_reason: "bought", p_set_count: Math.round(((view?.count ?? 0) + boughtQty) * 10) / 10, p_bought_on: fresh }, `Bought ${boughtQty} ${item.unit} ${item.name}`)
      : send({ p_reason: "bought", p_set_gauge: LEVEL_TO_GAUGE.plenty, p_bought_on: fresh }, `Bought ${item.name}`);
  const spoiled = () => send({ p_reason: "spoiled", ...(isCount ? { p_set_count: 0 } : { p_set_gauge: 0 }) }, `${item.name} thrown away`);

  const latest = history.data?.[0];
  return (
    <Sheet onClose={onClose}>
      <div className="row between">
        <div>
          <h2 style={{ fontSize: 22 }}>{item.name}</h2>
          <div className="small muted">{item.names.filter((n) => /[ऀ-ॿ]/.test(n)).slice(0, 2).join(" · ")}</div>
        </div>
        {view && <span className={`pill ${view.level}`}>{LEVEL_LABEL[view.level]}</span>}
      </div>
      {view?.estimated && <p className="small muted">This is an estimate: we take off about {item.daily_use} {item.unit} a day since it was last checked.</p>}

      <div className="card">
        <h3>How much is there now?</h3>
        {isCount ? (
          <div className="row between">
            <span className="muted">{item.unit}</span>
            <Stepper value={count} onChange={setCount} max={99} />
          </div>
        ) : (
          <LevelPicker value={level} onChange={setLevel} />
        )}
        <button className="btn" disabled={busy || (!isCount && !level)} onClick={save}>
          Save
        </button>
      </div>

      <div className="card">
        <h3>Bought more?</h3>
        {isCount ? (
          <div className="row between">
            <Stepper value={boughtQty} onChange={setBoughtQty} min={1} max={50} />
            <button className="btn secondary small" disabled={busy} onClick={bought}>
              Add {boughtQty} {item.unit}
            </button>
          </div>
        ) : (
          <button className="btn secondary" disabled={busy} onClick={bought}>
            Bought a fresh {item.unit}
          </button>
        )}
        {item.freshness !== "long" && line.row && (
          <button className="btn danger small" disabled={busy} onClick={spoiled}>
            It went bad, throw it out
          </button>
        )}
      </div>
      {error && <div className="error">{error}</div>}

      <div className="section-title">History</div>
      <div className="card">
        {history.isLoading && <p className="small muted">Loading…</p>}
        {history.data?.length === 0 && <p className="small muted">No changes yet.</p>}
        <div>
          {(history.data ?? []).map((c) => (
            <HistoryRow key={c.id} c={c} canUndo={c.id === latest?.id && !c.undone_by && c.reason !== "undo"} onUndo={() => onUndo(c.id).then(onClose)} />
          ))}
        </div>
      </div>
    </Sheet>
  );
}
