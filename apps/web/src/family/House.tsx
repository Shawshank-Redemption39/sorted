// House: the home's people, what it spent and who paid, how the groceries split, and the cook. The bar
// at the bottom shows only when something waits: someone at the door, or the cook's salary once it is
// due. Adding a payment is in All payments.
import { useState } from "react";
import { Icon, RowLink, Sheet, StripDock, Top } from "../components/ui";
import { flash } from "../components/Flash";
import { useFacts } from "../lib/data";
import { ist, monthName, payDue, rupeesText, type HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { capital, cookOf, initial } from "./common";
import { useNeedStrip, type Need } from "./needStrip";
import { FoodWeekRow, FoodWeekSheet } from "./FoodWeek";
import { CookSheet, CookTray, DaysOffSheet } from "./HouseCook";
import { doorWords, InviteSheet, JoinSheet, LeaveSheet, PersonSheet, useHomePeople } from "./People";
import { AddPayment, Payments, Spent, type Payer } from "./Spent";
import { GrocerySpend, ZeptoOrders } from "./Zepto";
import "./start.css";
import "./shop.css";
import "./house.css";

type Opened = { s: "invite" | "leave" | "all" | "zepto" | "add" | "food" | "cook" | "off" } | { s: "person" | "join"; id: string } | { s: "paid"; payer: Payer };

export function House() {
  const f = useFacts(useSession().householdId).data;
  const [open, setOpen] = useState<Opened | null>(null);
  if (!f) return <div className="page" />;
  const close = () => setOpen(null);
  const show = (s: "invite" | "leave" | "all" | "zepto" | "add" | "food" | "cook" | "off") => () => setOpen({ s });
  return (
    <div className="page no-nav house">
      <Top back="/more" />
      <header className="page-head">
        <h1 className="hl-big">{f.household.name}</h1>
      </header>
      <div className="pf-people">
        {(f.members ?? []).map((m) => (
          <button key={m.id} className="pf-person" onClick={() => setOpen({ s: "person", id: m.id })}>
            <span className={`pf-av${m.id === f.me?.id ? " me" : ""}`} aria-hidden="true">
              {initial(m.name)}
            </span>
            <b>{m.id === f.me?.id ? "You" : capital(m.name)}</b>
          </button>
        ))}
        <button className="pf-person" onClick={show("invite")}>
          <span className="pf-av new">
            <Icon name="plus" />
          </span>
          <b>Invite</b>
        </button>
      </div>

      <Spent f={f} onAll={show("all")} onPayer={(payer) => setOpen({ s: "paid", payer })} />
      <GrocerySpend f={f} />
      <div>
        <FoodWeekRow f={f} onOpen={show("food")} />
        <RowLink title="Taste and diet" sub={`${{ veg: "Veg", egg: "Veg and egg", nonveg: "Non-veg" }[(f.household.diet ?? "veg") as "veg" | "egg" | "nonveg"] ?? "Veg"}${f.household.no_onion_garlic ? ", no onion or garlic" : ""}`} to="/setup/taste?edit" />
      </div>
      <CookTray f={f} onCook={show("cook")} onOff={show("off")} />

      {/* One sheet whose inside changes, so the phone's back always closes it in one go. */}
      {open && (
        <Sheet onClose={close}>
          {open.s === "person" && <PersonSheet f={f} id={open.id} onPaid={() => setOpen({ s: "paid", payer: f.members!.find((m) => m.id === open.id)! })} onLeave={show("leave")} onClose={close} />}
          {open.s === "join" && <JoinSheet f={f} id={open.id} onClose={close} />}
          {open.s === "invite" && <InviteSheet f={f} />}
          {open.s === "leave" && <LeaveSheet f={f} onClose={close} />}
          {open.s === "all" && <Payments f={f} onAdd={show("add")} onZepto={show("zepto")} />}
          {open.s === "paid" && <Payments f={f} payer={open.payer} onAdd={show("add")} onZepto={show("zepto")} />}
          {open.s === "zepto" && <ZeptoOrders />}
          {open.s === "add" && (
            <AddPayment
              f={f}
              onSaved={(said) => {
                close();
                flash(said);
              }}
            />
          )}
          {open.s === "food" && <FoodWeekSheet f={f} onClose={close} />}
          {open.s === "cook" && <CookSheet f={f} onOff={show("off")} />}
          {open.s === "off" && <DaysOffSheet f={f} onClose={close} />}
        </Sheet>
      )}
      <HouseNav f={f} onJoin={(id) => setOpen({ s: "join", id })} />
    </div>
  );
}

function HouseNav({ f, onJoin }: { f: HomeFacts; onJoin: (id: string) => void }) {
  const h = useHomePeople(f);
  const needs: Need[] = h.waiting.map((p) => {
    const words = doorWords(p, f.me?.id);
    return {
      key: p.id,
      title: words.title,
      sub: h.error ?? words.sub,
      act: (
        <span className="strip-two">
          <button className="strip-pill quiet" disabled={h.busy} onClick={() => onJoin(p.id)}>
            No
          </button>
          <button className="strip-pill" disabled={h.busy} onClick={() => h.change("approve_member", p.id, words.done)}>
            Let in
          </button>
        </span>
      ),
    };
  });
  const due = f.cook ? payDue(f.pay, ist(new Date()).date) : null;
  if (due?.remind) {
    const { month, amount_inr, days_worked } = due.month;
    needs.push({ key: "pay", title: `Pay ${capital(cookOf(f))} for ${monthName(month)}`, sub: `${rupeesText(amount_inr ?? f.pay!.monthly_inr!)}, ${days_worked} day${days_worked === 1 ? "" : "s"} worked`, to: "/money", word: "Pay" });
  }
  return <StripDock strip={useNeedStrip(needs).strip} />;
}
