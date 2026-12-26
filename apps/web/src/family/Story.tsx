// The story around setup (approved mockup, 21 Dec): two screens that open the app for a new
// person, before they add their home, and show the daily kitchen chase and what Sorted does about it, a small "what this does" card on the
// setup steps, and one simple screen at the end: today pick 2 days, from tomorrow pick 1.
// Everything here is drawn with CSS from the home's own answers: no pictures to download.
import { useState, type ReactNode } from "react";
import { addDays, checkDeadline, clock, ist, shortDay, weekdayOf, type IsoDate, type Weekday } from "../lib/engines";

const STORY_KEY = "sorted-setup-story-seen";
export const storySeen = () => localStorage.getItem(STORY_KEY) === "1";
export const markStorySeen = () => localStorage.setItem(STORY_KEY, "1");

// One chat, one story: a missing gobi turns into four messages and a late order, and the next
// morning it happens again. Words are neutral for whoever in the home is typing.
const CHAT: { me?: boolean; text: string; at: string; sep?: string }[] = [
  { me: true, text: "Rekha ji, kal lunch mein kya banega?", at: "9:40 PM" },
  { text: "Aloo gobi bana dein? Gobi hai na ghar mein?", at: "9:52 PM" },
  { me: true, text: "Pata nahi 😅 ek min, fridge dekhte hain", at: "9:53 PM" },
  { me: true, text: "Nahi hai. Abhi Zepto se mangwa lete hain", at: "10:05 PM" },
  { sep: "Next morning", text: "Chole ke liye kabuli chana bhi khatam hai 🙁", at: "10:34 AM" },
  { me: true, text: "Phir se?! 🤦", at: "10:35 AM" },
];

/** The first two screens of the app. Tap to move on, so everyone reads at their own pace. */
export function SetupStory({ onDone, onSkip }: { onDone: () => void; onSkip: () => void }) {
  const [i, setI] = useState(0);
  const leave = (go: () => void) => {
    markStorySeen();
    go();
  };
  return (
    <div className="page no-nav story">
      <div className="top">
        <button className="link" style={{ marginLeft: "auto" }} onClick={() => leave(onSkip)}>
          Skip
        </button>
      </div>
      {i === 0 ? (
        <div className="story-body">
          <div className="eyebrow">Sound familiar?</div>
          <h1 className="story-head">The daily kitchen chase.</h1>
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
      ) : (
        <div className="story-body">
          <div className="brand-mark big">Sorted :)</div>
          <h2>Your kitchen, planned two days ahead.</h2>
          <ol className="promise">
            <li>You pick the food</li>
            <li>Your cook checks the kitchen</li>
            <li>Zepto brings what's missing</li>
          </ol>
          <p className="muted">Setup takes 2 minutes.</p>
        </div>
      )}
      <div className="bottom-bar">
        <div className="dots">
          <span className={i === 0 ? "on" : ""} />
          <span className={i === 1 ? "on" : ""} />
        </div>
        <button className="btn" onClick={() => (i === 0 ? setI(1) : leave(onDone))}>
          {i === 0 ? "There's an easier way" : "Set up my home"}
        </button>
      </div>
    </div>
  );
}

/** The dashed "what this does" card on a setup step. */
export function WhyCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="why-card">
      <div className="why-k">{title}</div>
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
      <div className="daystrip even">
        {days.map((d, k) => (
          <div key={d} className="d">
            <b>{shortDay(d)}</b>
            <span>{names.length ? [names[(2 * k) % names.length], names[(2 * k + 1) % names.length]].filter((x, j, a) => a.indexOf(x) === j).join(", ") : "…"}</span>
          </div>
        ))}
      </div>
      <span className="small muted">Sorted suggests from your list, two days ahead. You can always change a meal.</span>
    </WhyCard>
  );
}

/** Step 4: why two days ahead, from the visit time the family is typing: who checks the next two cooking days, and when. */
export function WhyTwoDays({ cook, arrives, off }: { cook: string; arrives: string; off: Weekday[] }) {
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

/** The end of setup: today pick 2 days, from tomorrow pick 1. */
export function DaysRule({ first, second, later }: { first: IsoDate[]; second: IsoDate[]; later: IsoDate }) {
  return (
    <div className="rule">
      <div>
        <div className="eyebrow">Today</div>
        <div className="rule-h">Pick {first.length === 1 ? "1 day" : `${first.length} days`}</div>
        <div className="daystrip big">
          {first.map((d) => (
            <div key={d} className="d pick">
              <b>{shortDay(d)}</b>
            </div>
          ))}
          <div className="d dim">
            <b>{shortDay(later)}</b>
          </div>
        </div>
      </div>
      <div>
        <div className="eyebrow">From tomorrow, each day</div>
        <div className="rule-h">Pick 1 day</div>
        <div className="daystrip big">
          {second.map((d, k) => (
            <div key={d} className={`d${k === second.length - 1 ? " pick" : " dim"}`}>
              <b>{shortDay(d)}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
