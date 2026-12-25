import { useFacts } from "../lib/data";
import { useSession } from "../lib/session";
import { FamilyNav } from "./common";
import { Spent } from "./Spent";

export function House() {
  const f = useFacts(useSession().householdId).data;
  if (!f) return <div className="page tab" />;
  return (
    <div className="page tab">
      <Spent f={f} />
      <FamilyNav />
    </div>
  );
}
