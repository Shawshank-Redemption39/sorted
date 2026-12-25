// House: the home's people, what it spent and who paid, and the cook. (Wireframe approved 25 Dec;
// it takes the place of Profile and Money.) The strip above the tabs holds the one thing to do:
// someone at the door, the cook's salary once it is due, or else adding something you paid for.
import { useState } from "react";
import { Icon, Sheet } from "../components/ui";
import { flash } from "../components/Flash";
import { useFacts } from "../lib/data";
import { ist, monthName, payDue, rupeesText, type HomeFacts } from "../lib/engines";
import { useSession } from "../lib/session";
import { FamilyNav, SettingsGear, capital, cookOf } from "./common";
import { useNeedStrip, type Need } from "./needStrip";
import { FoodWeekRow, FoodWeekSheet } from "./FoodWeek";
import { CookSheet, CookTray, DaysOffSheet } from "./HouseCook";
import { InviteSheet, JoinSheet, LeaveSheet, PersonSheet, useHomePeople } from "./People";
import { AddPayment, Payments, Spent, type Payer } from "./Spent";
import { GrocerySpend } from "./Zepto";
import "./house.css";

type Opened = { s: "invite" | "leave" | "all" | "zepto" | "add" | "food" | "cook" | "off" } | { s: "person" | "join"; id: string } | { s: "paid"; payer: Payer };

export function House() {
  const f = useFacts(useSession().householdId).data;
  const [open, setOpen] = useState<Opened | null>(null);
  if (!f) return <div className="page tab house" />;
  const close = () => setOpen(null);
  const show = (s: "invite" | "leave" | "all" | "zepto" | "add" | "food" | "cook" | "off") => () => setOpen({ s });
  return (
    <div className="page tab house">
      <div className="tab-head">
        <h1>{f.household.name}</h1>
        <SettingsGear />
      </div>
      <div className="folks">
        {(f.members ?? []).map((m) => (
          <button key={m.id} onClick={() => setOpen({ s: "person", id: m.id })}>
            <span className="face" aria-hidden="true">
              {m.name[0]?.toUpperCase()}
            </span>
            {m.id === f.me?.id ? "You" : capital(m.name)}
          </button>
        ))}
        <button onClick={show("invite")}>
          <span className="face new">
            <Icon name="plus" />
          </span>
          Invite
        </button>
      </div>

      <Spent f={f} onAll={show("all")} onPayer={(payer) => setOpen({ s: "paid", payer })} />
      <div>
        <FoodWeekRow f={f} onOpen={show("food")} />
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
          {open.s === "zepto" && <GrocerySpend />}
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
      <HouseNav f={f} onJoin={(id) => setOpen({ s: "join", id })} onAdd={show("add")} />
    </div>
  );
}

function HouseNav({ f, onJoin, onAdd }: { f: HomeFacts; onJoin: (id: string) => void; onAdd: () => void }) {
  const h = useHomePeople(f);
  const needs: Need[] = h.waiting.map((p) => {
    const name = capital(p.username);
    return {
      key: p.id,
      title: `${name} wants to join`,
      sub: h.error ?? "Asked with your home's link",
      act: (
        <span className="strip-two">
          <button className="strip-pill quiet" disabled={h.busy} onClick={() => onJoin(p.id)}>
            No
          </button>
          <button className="strip-pill" disabled={h.busy} onClick={() => h.change("approve_member", p.id, `${name} is in`)}>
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
  if (!needs.length)
    needs.push({
      key: "add",
      title: "Paid for something?",
      sub: "Zepto orders add themselves",
      act: (
        <button className="strip-pill" onClick={onAdd}>
          Add
        </button>
      ),
    });
  return <FamilyNav strip={useNeedStrip(needs).strip} />;
}
