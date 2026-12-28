// Dishes suggested earlier, still waiting for someone to add or remove them.
import { useState } from "react";
import { ConfirmSheet, ErrorNote } from "../components/ui";
import { flash } from "../components/Flash";
import { Plate } from "../components/Plate";
import { dayLabel, ist, type HomeFacts, type Suggestion } from "../lib/engines";
import { isNotAgain, useRun } from "./common";

/** Dishes suggested before anyone could add one straight to the plan (22 Dec): they show here until
 *  someone adds or removes them. */
export function Suggested({ f }: { f: HomeFacts }) {
  const today = ist(new Date()).date;
  const open = (f.suggestions ?? []).filter((s) => s.status === "open");
  if (!open.length) return null;
  return (
    <>
      <div className="section-title">Suggested earlier</div>
      {open.map((s) => (
        <SuggestionCard key={s.id} f={f} s={s} today={today} />
      ))}
    </>
  );
}

function SuggestionCard({ f, s, today }: { f: HomeFacts; s: Suggestion; today: string }) {
  const { run, error, busy } = useRun();
  const [text, setText] = useState("");
  const [dropping, setDropping] = useState(false);
  const mine = s.by_id === f.me?.id;
  return (
    <div className="card float sugg">
      <div className="row sugg-top">
        <span className="sugg-plate">
          <Plate name={s.name} id={s.dish_id} size={88} />
        </span>
        <div className="grow stack tight">
        <h3>{s.name}</h3>
        <span className="small muted">
          {dayLabel(s.date, today)} {s.meal} · {mine ? "you" : (s.by ?? "someone")} suggested
          {isNotAgain(f, s) ? " · someone said “not again” to this lately" : ""}
        </span>
        </div>
      </div>
      {s.comments.map((c) => (
        <div key={c.id} className="comment">
          <b>{c.by ?? "Someone"}</b>
          {c.body}
        </div>
      ))}
      <div className="row">
        <input className="input" placeholder="Comment" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} aria-label={`Comment on ${s.name}`} />
        <button className="btn sm secondary" style={{ width: "auto" }} disabled={!text.trim() || busy} onClick={async () => (await run("comment_suggestion", { p_suggestion: s.id, p_body: text })) && setText("")}>
          Comment
        </button>
      </div>
      <button className="btn sm secondary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={async () => (await run("add_suggestion_to_plan", { p_suggestion: s.id })) && flash(`${s.name} is in the plan for ${dayLabel(s.date, today)} ${s.meal}`)}>
        Add to {dayLabel(s.date, today)} {s.meal}
      </button>
      {(mine || f.me?.role === "admin") && (
        <button className="link" onClick={() => setDropping(true)}>
          Remove this suggestion
        </button>
      )}
      <ErrorNote error={error} />
      {dropping && (
        <ConfirmSheet
          title={`Remove ${s.name}?`}
          body={`It goes for everyone at home${s.comments.length ? ", with its comments" : ""}. The plan doesn't change.`}
          yes="Remove suggestion"
          no="Keep it"
          danger
          busy={busy}
          onYes={async () => {
            if (await run("drop_suggestion", { p_suggestion: s.id })) flash(`Removed ${s.name}`);
            setDropping(false);
          }}
          onClose={() => !busy && setDropping(false)}
        />
      )}
    </div>
  );
}
