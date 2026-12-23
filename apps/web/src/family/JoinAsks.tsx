import { ErrorNote } from "../components/ui";
import { usePeople } from "../lib/data";
import type { HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { useRun } from "./common";

/** People who opened the home's invite and are waiting to be let in. Only admins see this, on Today and in Profile. */
export function JoinAsks({ f }: { f: HomeFacts }) {
  const { isAdmin } = useSession();
  const people = usePeople(f.household.id);
  const { run, busy, error, toast } = useRun();
  const waiting = isAdmin ? (people.data ?? []).filter((p) => p.status === "waiting") : [];
  const answer = async (fn: string, id: string, done: string) => {
    if (await run(fn, { p_member_id: id }, done)) await people.refetch();
  };
  return (
    <>
      {waiting.map((p) => (
        <div key={p.id} className="card ask">
          <h3>{p.username} wants to join</h3>
          <div className="row">
            <button className="btn sm" disabled={busy} onClick={() => answer("approve_member", p.id, `${p.username} is in`)}>
              Let in
            </button>
            <button className="btn sm ghost" disabled={busy} onClick={() => answer("remove_member", p.id, `${p.username} declined`)}>
              Decline
            </button>
          </div>
        </div>
      ))}
      <ErrorNote error={error} />
      {toast.node}
    </>
  );
}
