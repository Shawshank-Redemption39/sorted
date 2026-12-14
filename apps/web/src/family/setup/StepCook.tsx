import { CookCard, CookInvite, FamilyInvite } from "../../components/invite";
import { useCookLinks } from "../../lib/data";
import { useSession } from "../../lib/session";
import type { StepProps } from "./Setup";

export function StepCook({ home, next, busy }: StepProps) {
  const { isAdmin } = useSession();
  const cooks = useCookLinks(home.id);
  return (
    <>
      <h2>Bring in your cook and family</h2>
      <p className="muted">Your cook uses WhatsApp only. Family use this app.</p>
      {(cooks.data ?? []).map((l) => (
        <CookCard key={l.id} link={l} isAdmin={isAdmin} />
      ))}
      <CookInvite code={home.house_code} homeName={home.name} />
      <FamilyInvite code={home.house_code} homeName={home.name} />
      <div className="bottom-bar">
        <button className="btn" disabled={busy} onClick={() => next()}>
          Finish setup
        </button>
        <p className="small muted center">You can do this later from Settings.</p>
      </div>
    </>
  );
}
