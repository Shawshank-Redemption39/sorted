import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { ErrorNote, Progress, Top } from "../../components/ui";
import { supabase, friendlyError } from "../../lib/supabase";
import { useSession } from "../../lib/session";
import type { Household } from "../../lib/engines";
import { StepHome } from "./StepHome";
import { StepDishes } from "./StepDishes";
import { StepDiet } from "./StepDiet";
import { StepKitchen } from "./StepKitchen";
import { StepCook } from "./StepCook";

export const SETUP_STEPS = 5;

export interface StepProps {
  home: Household;
  /** Save settings on the home and move on to the next step. */
  next: (patch?: Partial<Household>) => Promise<void>;
  busy: boolean;
}

export function Setup() {
  const { step: raw } = useParams();
  const step = Number(raw);
  const { home, refresh } = useSession();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!home) return null;
  if (!(step >= 1 && step <= SETUP_STEPS)) return <Navigate to={`/setup/${Math.min(home.setup_step, SETUP_STEPS)}`} replace />;

  async function next(patch: Partial<Household> = {}) {
    setBusy(true);
    setError(null);
    try {
      const setup_step = Math.max(home!.setup_step, step + 1);
      const { error } = await supabase.from("households").update({ ...patch, setup_step }).eq("id", home!.id);
      if (error) throw error;
      await refresh();
      nav(step < SETUP_STEPS ? `/setup/${step + 1}` : "/", { replace: step >= SETUP_STEPS });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const props: StepProps = { home, next, busy };
  return (
    <div className="page no-nav">
      <Top back={step > 1 ? `/setup/${step - 1}` : undefined} />
      <Progress step={step} of={SETUP_STEPS} />
      <ErrorNote error={error} />
      {step === 1 && <StepHome key={1} {...props} />}
      {step === 2 && <StepDishes key={2} {...props} />}
      {step === 3 && <StepDiet key={3} {...props} />}
      {step === 4 && <StepKitchen key={4} {...props} />}
      {step === 5 && <StepCook key={5} {...props} />}
    </div>
  );
}
