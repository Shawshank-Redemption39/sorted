// The story around setup (approved mockup, 21 Dec): two screens that open the app for a new
// person, before they add their home, and show the daily kitchen chase and what Sorted does about it, a small "what this does" card on the
// setup steps, and one simple screen at the end: today pick 2 days, from tomorrow pick 1.
// The pictures are the app's own plate and ingredient cut-outs; the rest is drawn from the home's answers.
import { useState, type ReactNode } from "react";
import { Ing, Plate } from "../components/Plate";
import { Dock } from "../components/Cutout";
import { Arrow, WelcomeArt } from "./Welcome";
import "./start.css";
import { addDays, checkDeadline, clock, ist, shortDay, weekdayOf, type IsoDate, type Weekday } from "../lib/engines";

const STORY_KEY = "sorted-setup-story-seen";
export const storySeen = () => localStorage.getItem(STORY_KEY) === "1";
export const markStorySeen = () => localStorage.setItem(STORY_KEY, "1");

// One chat, one story: a missing gobi turns into four messages and a late order, and the next
// morning it happens again. Words are neutral for whoever in the home is typing.
const CHAT: { me?: boolean; text: string; at: string; sep?: string }[] = [
  { me: true, text: "Rekha ji, kal lunch mein kya banega?", at: "9:40 PM" },
  { text: "Aloo gobi bana dein? Gobi hai na ghar mein?", at: "9:52 PM" },
  { me: true, text: "Pata nahi, ek min, fridge dekhte hain", at: "9:53 PM" },
  { me: true, text: "Nahi hai. Abhi Zepto se mangwa lete hain", at: "10:05 PM" },
  { sep: "Next morning", text: "Chole ke liye kabuli chana bhi khatam hai", at: "10:34 AM" },
  { me: true, text: "Phir se?!", at: "10:35 AM" },
];

/** The first two screens of the app. Tap to move on, so everyone reads at their own pace. */
export function SetupStory({ onDone, onSkip }: { onDone: () => void; onSkip: () => void }) {
  const [i, setI] = useState(0);
  const leave = (go: () => void) => {
    markStorySeen();
    go();
  };
  return (
    <div className={`page no-nav story start s${i}`}>
      <div className="top">
        {i === 1 && (
          <button className="back" aria-label="Back" onClick={() => setI(0)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14.5 5.5 8 12l6.5 6.5" />
            </svg>
          </button>
        )}
        <button className="mini" style={{ marginLeft: "auto" }} onClick={() => leave(onSkip)}>
          Skip
        </button>
      </div>
      {i === 0 ? (
        <>
          <div className="start-head">
            <span className="kicker-k">Sound familiar?</span>
            <h1 className="hl-big">The daily kitchen chase.</h1>
          </div>
          <div className="chase">
            <span className="chase-i c1" aria-hidden="true"><Ing name="potato" size={64} /></span>
            <span className="chase-i c2" aria-hidden="true"><Ing name="tomato" size={58} /></span>
            <div className="chat" role="list" aria-label="A chat with the cook">
              <div className="chat-hd">
                <span className="avatar">R</span>
                <b>Rekha (cook)</b>
              </div>
              {CHAT.map((m, k) => (
                <div key={k} role="listitem" style={{ animationDelay: `${0.25 + k * 0.6}s` }} className={`chat-in${k > 0 && !m.sep && Boolean(CHAT[k - 1]!.me) !== Boolean(m.me) ? " turn" : ""}`}>
                  {m.sep && (
                    <div className="chat-sep">
                      <span>{m.sep}</span>
                    </div>
                  )}
                  <div className={`bubble${m.me ? " me" : ""}`}>
                    {m.text}
                    <span className="tm">{m.at}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <WelcomeArt small />
          <div className="start-head">
            <span className="kicker-k">Sorted :)</span>
            <h1 className="hl-big mid">Your kitchen, planned two days ahead.</h1>
          </div>
          <ol className="promise start-promise">
            <li>
              <span className="pr-pic" aria-hidden="true"><Plate name="Rajma" id="rajma" size={64} /></span>
              <b>You pick the food</b>
            </li>
            <li>
              <span className="pr-pic" aria-hidden="true"><Ing name="tomato" size={64} /></span>
              <b>Your cook checks the kitchen</b>
            </li>
            <li>
              <span className="pr-pic" aria-hidden="true"><Ing name="onion" size={64} /></span>
              <b>Zepto brings what's missing</b>
            </li>
          </ol>
          <p className="hl-sub">Setup takes 2 minutes.</p>
        </>
      )}
      <Dock>
        <div className="dots">
          <span className={i === 0 ? "on" : ""} />
          <span className={i === 1 ? "on" : ""} />
        </div>
        <button className="btn" onClick={() => (i === 0 ? setI(1) : leave(onDone))}>
          {i === 0 ? "There's an easier way" : "Set up my home"} <Arrow />
        </button>
      </Dock>
    </div>
  );
}

/** The dashed "what this does" card on a setup step. */
export function WhyCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="why-card start-why">
      <span className="section-title">{title}</span>
      {children}
    </div>
  );
}

/** Step 1: what the cook will see, live as the name and count change. */
export function CookSees({ word, eaters }: { word: string; eaters: number }) {
  const w = word.trim() || "Sharma";
  return (
    <WhyCard title="What your cook will see">
      <div className="wa-chat">
        <div className="wa-b me">
          <mark>{w}</mark>
        </div>
        <div className="wa-b">
          <b><mark>{w}</mark>{/घर$/.test(w) ? "" : " ghar"}</b>
          <br />
          <b>Aaj lunch</b> (<mark>{eaters} log</mark>)
          <br />
          Aloo gobi: 1 gobi, 2 aloo…
        </div>
      </div>
      <span className="small muted">Your cook types the home's name on arriving. Food is planned for {eaters}.</span>
    </WhyCard>
  );
}

/** Step 3: the picked dishes, spread over the next three days. */
export function DishesPlan({ names }: { names: string[] }) {
  const today = ist(new Date()).date;
  const days = [1, 2, 3].map((n) => addDays(today, n));
  return (
    <WhyCard title="What Sorted does with these">
      <div className="plan-days">
        {days.map((d, k) => {
          const two = names.length ? [names[(2 * k) % names.length]!, names[(2 * k + 1) % names.length]!].filter((x, j, a) => a.indexOf(x) === j) : [];
          return (
            <div key={d} className="plan-day">
              <span className="pd-plates" aria-hidden="true">
                {two.length ? two.map((n) => <Plate key={n} name={n} size={58} />) : <span className="plate-empty stone" style={{ width: 58, height: 58 }} />}
              </span>
              <b>{shortDay(d)}</b>
              <span>{two.length ? two.join(", ") : "…"}</span>
            </div>
          );
        })}
      </div>
      <span className="small muted">Sorted suggests from your list, two days ahead. You can always change a meal.</span>
    </WhyCard>
  );
}

/** Step 4: why two days ahead, from the visit time the family is typing: who checks the next two cooking days, and when. */
export function WhyTwoDays({ cook, arrives, off, onWa = true }: { cook: string; arrives: string; off: Weekday[]; onWa?: boolean }) {
  const now = new Date();
  const today = ist(now).date;
  const name = cook.trim() || "Your cook";
  const schedule = { arrives_at: arrives, days_off: off, leave_dates: [], meals: [] };
  const days = Array.from({ length: 13 }, (_, k) => addDays(today, k + 1))
    .filter((d) => !off.includes(weekdayOf(d)))
    .slice(0, 2)
    .map((date) => {
      const visit = checkDeadline(date, schedule);
      return { date, visit: visit && visit > now ? visit : null };
    });
  const yours = days.find((d) => !d.visit);
  return (
    <WhyCard title="Why we plan two days ahead">
      <div className="daystrip">
        <div className="d today">
          <b>{shortDay(today)}</b>
          <span>today</span>
        </div>
        {days.map(({ date, visit }) => (
          <div key={date} className={`d ${visit ? "check" : "pick"}`}>
            <b>{shortDay(date)}</b>
            <span>{visit ? `${name} checks ${shortDay(ist(visit).date)} ${clock(arrives)}` : "you check"}</span>
          </div>
        ))}
      </div>
      <span className="small muted">
        {name} checks the kitchen on the visit before the food is cooked.
        {yours && ` ${shortDay(yours.date)} is too soon for that, so you check it yourself, just this once.`}
        {!onWa && ` This needs ${name === "Your cook" ? "your cook" : name}'s WhatsApp number. Until it's added, you check every day yourself.`}
      </span>
    </WhyCard>
  );
}

/** Send the link: what the cook does on each visit. */
export function CookVisit({ cook, word }: { cook: string; word: string }) {
  return (
    <WhyCard title={`What ${cook} does, each visit`}>
      <div className="wa-chat">
        <div className="wa-b me">{word}</div>
        <div className="wa-b">
          <b>Kal lunch:</b> Aloo gobi: <mark>1 gobi</mark>…
          <br />
          <b>Kal dinner:</b> Chole: <mark>1½ cup kabuli chana</mark>…
          <br />
          Sab saamaan ghar mein hai?
        </div>
        <div className="wa-b me">
          <span className="wave" aria-hidden="true">
            {[6, 12, 9, 14, 7, 11, 5].map((h, k) => (
              <i key={k} style={{ height: h }} />
            ))}
          </span>
          "gobi khatam, chana bhi nahi"
        </div>
      </div>
      <span className="small muted">You get "{cook} asked for 2 things" with one Approve tap. At 7 PM they're in your Zepto cart.</span>
    </WhyCard>
  );
}

/** The end of setup: today pick 2 days, from tomorrow pick 1. Each day is a plate: the ones to pick
 *  are empty plates waiting for food, the rest are faint. */
export function DaysRule({ first, second, later }: { first: IsoDate[]; second: IsoDate[]; later: IsoDate }) {
  return (
    <div className="rule start-rule">
      <div>
        <span className="kicker-k">Today</span>
        <div className="rule-h">Pick {first.length === 1 ? "1 day" : `${first.length} days`}</div>
        <div className="day-plates">
          {first.map((d) => (
            <DayPlate key={d} day={d} pick />
          ))}
          <DayPlate day={later} />
        </div>
      </div>
      <div>
        <span className="kicker-k">From tomorrow, each day</span>
        <div className="rule-h">Pick 1 day</div>
        <div className="day-plates">
          {second.map((d, k) => (
            <DayPlate key={d} day={d} pick={k === second.length - 1} />
          ))}
        </div>
      </div>
    </div>
  );
}

function DayPlate({ day, pick }: { day: IsoDate; pick?: boolean }) {
  return (
    <span className={`day-plate${pick ? " pick" : ""}`}>
      <span className="plate-empty stone" style={{ width: 76, height: 76 }} aria-hidden="true" />
      <b>{shortDay(day)}</b>
    </span>
  );
}
