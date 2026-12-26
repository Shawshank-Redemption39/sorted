// Today. One question at a time, and the one tap that answers it.
//
// The owner (25 Dec): "I want the user to see the action he needs to do only: select meal, place
// order. The flow should be super simple." So this screen is one of four, for the soonest meal that
// needs someone (packages/engines/src/meals/next.ts decides which):
//   pick    "What's for dinner?" and four plates: tap one
//   order   what that meal is missing, and one button that orders it
//   pay     the Zepto bag, and one button that pays
//   calm    nothing to do: the next meal, and when it is cooked
// What someone asked, the week, the shop, the kitchen and money are behind the round button (More).
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { FirstPrompts } from "./FirstPrompts";
import { useNeeds } from "./More";
import { OrderBody } from "./Order";
import { Ideas } from "./Ideas";
import { useToast } from "../components/ui";
import { Circle, Dock, FloatPlate, MealPlate } from "../components/Cutout";
import { ZeptoBag } from "./ZeptoBag";
import { rpc, useFacts, useRefreshFacts } from "../lib/data";
import { cartTotalPaise, firstPlanDays, listWords, nextStep, paiseText, type HomeFacts, type MealState, type NextStep } from "../lib/engines";
import { capital } from "./common";
import { KeepMyFood } from "./MealBits";
import { useLanding } from "../lib/motion";
import { useSession } from "../lib/session";
import { useSuggestDays } from "../lib/suggest";
import { useZepto } from "../lib/zepto";
import "./today.css";

export const TONE: Record<MealState, "go" | "wait" | "act" | "off"> = {
  not_picked: "act",
  waiting_check: "wait",
  check_yourself: "act",
  all_there: "go",
  needs_buying: "act",
  ready: "go",
  with_cook: "wait",
  cooking: "wait",
  in_cart: "go",
  cooked: "go",
  not_cooked: "off",
  no_cooking: "off",
};

export function Home() {
  const { householdId } = useSession();
  const f = useFacts(householdId).data;
  const refresh = useRefreshFacts();
  const toast = useToast();
  useNewEvents(f, toast.show);
  useSuggestDays(f);
  useEffect(() => {
    if (!householdId) return;
    const t = setTimeout(() => rpc("mark_events_seen", { p_household: householdId }).then(refresh).catch(() => {}), 4000);
    return () => clearTimeout(t);
  }, [householdId, refresh]);
  if (!f) return <div className="page" />;
  const now = new Date();
  const step = nextStep(f, now, firstPlanDays(f, now));
  const search = step.kind === "pick" ? `/find/${step.meal.date}/${step.meal.meal}` : null;
  return (
    <div className={`page today today-${step.kind}`} data-step={step.kind}>
      <div className="today-top">
        {search ? <Circle to={search} icon="search" label="Search dishes" orange /> : <span className="today-home">{f.household.name}</span>}
        <MoreButton f={f} />
      </div>
      {step.kind === "pick" && <Ideas key={`${step.meal.date}${step.meal.meal}`} f={f} meal={step.meal} what={step.what} />}
      {step.kind === "order" && <OrderBody key={step.meal.id} f={f} date={step.meal.date} meal={step.meal.meal} />}
      {step.kind === "pay" && <InTheBag f={f} step={step} />}
      {step.kind === "calm" && <Calm f={f} step={step} />}
      <FirstPrompts f={f} />
      {toast.node}
    </div>
  );
}

/** The round button to everything else, with how many people or things wait for an answer. */
function MoreButton({ f }: { f: HomeFacts }) {
  const { active } = useSession();
  const { needs } = useNeeds(f);
  const letter = (active?.username ?? "").trim().charAt(0).toUpperCase() || "•";
  return (
    <Link className="circle today-more" to="/more" aria-label={needs.length ? `More, ${needs.length} waiting for you` : "More"}>
      {letter}
      {needs.length > 0 && <span className="badge">{needs.length}</span>}
    </Link>
  );
}

const says = (names: string[]) => capital(listWords(names.map((n) => n.toLowerCase())));

/** What was missing is in the Zepto cart: the bag, what it costs, one button. */
function InTheBag({ f, step }: { f: HomeFacts; step: Extract<NextStep, { kind: "pay" }> }) {
  const z = useZepto(f.household.id).data;
  const lines = z?.lines ?? [];
  const n = lines.reduce((s, l) => s + l.quantity, 0);
  const waiting = !n && z?.order?.status === "awaiting_payment" ? z.order : null; // ordered, not paid yet
  const total = cartTotalPaise(lines.map((l) => ({ variantId: l.variant_id, quantity: l.quantity, pricePaise: l.price_paise })));
  return (
    <>
      <div className="today-art">
        <ZeptoBag size={190} />
      </div>
      <header className="today-head">
        <h1 className="hl-big">{waiting ? "Almost there." : "In the bag."}</h1>
        <p className="hl-sub">
          {n > 0 ? (
            <>
              <b>
                {n} {n === 1 ? "thing" : "things"} for {step.what}.
              </b>{" "}
              Pay, and it comes in minutes.
            </>
          ) : waiting ? (
            <>
              Zepto is waiting for <b>{paiseText(waiting.total_paise)}</b>. It sets off once you pay.
            </>
          ) : (
            <>What {step.what} needs is on Zepto.</>
          )}
        </p>
      </header>
      <Dock>
        <Link className="btn" to="/zepto?bill">
          {waiting ? `Pay ${paiseText(waiting.total_paise)}` : n > 0 ? `Pay ${paiseText(total)} on Zepto` : "Open Zepto"}
        </Link>
      </Dock>
    </>
  );
}

function Calm({ f, step }: { f: HomeFacts; step: Extract<NextStep, { kind: "calm" }> }) {
  const m = step.meal;
  const art = useRef<HTMLDivElement>(null);
  useLanding(art);
  const cook = capital(f.cook?.name ?? "your cook");
  return (
    <>
      <div className="today-art" ref={art}>{m ? <FloatPlate dish={null} size={0} art={<MealPlate dishes={m.dishes} size={280} />} to={m.id ? `/dish/${m.id}/${m.dishes[0]!.position}` : undefined} ariaLabel={`${m.dishes[0]!.name}: what goes into it`} /> : <span className="plate-empty stone bare" style={{ width: 230, height: 230 }} />}</div>
      <header className="today-head">
        <h1 className="hl-big">All sorted.</h1>
        <p className="hl-sub">
          {m ? (
            <>
              <b>{says(m.dishes.map((d) => d.name))}</b> for {step.what}. {step.cooking ? `${cook} is cooking now.` : step.at ? `${cook} comes at ${step.at}.` : ""}
            </>
          ) : (
            "Nothing needs you right now."
          )}
        </p>
        {m && step.cooking && <KeepMyFood f={f} m={m} className="tab-link" />}
        <Link className="btn secondary today-week" to="/week">
          Plan another day
        </Link>
      </header>
    </>
  );
}

/** A new update from the cook shows as a toast, and as a phone alert if allowed. */
function useNewEvents(f: HomeFacts | undefined, show: (t: { text: string }) => void) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    const newest = f?.events[0];
    if (!newest) return;
    if (last.current && last.current !== newest.id) {
      show({ text: newest.title });
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
        new Notification(newest.title, { body: newest.body ?? undefined, icon: "/icon-192.png" });
      }
    }
    last.current = newest.id;
  }, [f?.events, show]);
}
