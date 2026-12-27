// What is left at home, worked out from the kitchen diary. Pure: diary in, estimates out.
//
// For each item Sorted walks through its diary in order and keeps a private guess in grams:
//   bought    adds (the pack's weight, or what this home usually buys)
//   used      takes away what the dish needs, at this home's own rate
//   each day  takes away daily use (milk in tea, fruit), at this home's own rate
//   seen      at least that much was there
//   low, out  what is really left: the moment Sorted learns this home's rate
//   bought again without a word: the last pack was probably nearly finished, which teaches a little
//
// Only foods where one pack lasts many meals (atta, dal, onion) are followed by amount. Others (gobhi,
// paneer) are simply there until cooked or too old, and jars and packets are only what someone says.
//
// The rate is the learning part. If the recipes say an onion bag lasts 10 days and it ran out in
// 7, this home uses more than the recipes say, and the next guess is made at the new rate.
// Every guess carries how unsure it is. That decides who has to do anything: Sorted asks only
// when it can't tell, or when it hasn't yet been right often enough about that item.

import type { IsoDate, IsoDateTime, Meal } from "../../../shared/src/index.ts";
import { addDays, ist } from "../days/days.ts";

export type KitchenWhat = "bought" | "used" | "seen" | "low" | "out";

export interface KitchenEvent {
  id: number;
  item_id: string | null;
  name: string;
  what: KitchenWhat;
  amount_g: number | null;
  how: "zepto" | "list" | "meal" | "cook" | "family";
  by: string | null;
  detail: string | null;
  at: IsoDateTime;
}

/** How closely an item is followed: how much is left, there or not, or only what someone says. */
export type Track = "amount" | "yesno" | "no";

/** How an item runs down, from the catalog. All starting guesses. */
export interface KitchenItem {
  id: string;
  name: string;
  shelf: string;
  daily_g: number | null; // per person per day, outside planned dishes
  buy_g: number | null;
  keeps_days: number | null; // null: keeps for months
  everyday: boolean; // salt, oil: never asked about before cooking
  track: Track;
}

export interface KitchenNeed {
  date: IsoDate;
  meal: Meal;
  item_id: string | null;
  name: string;
  grams: number | null;
}

/** What kitchen_facts() returns. */
export interface KitchenFacts {
  eaters: number;
  events: KitchenEvent[];
  items: KitchenItem[];
  needs: KitchenNeed[];
}

export type StockStatus = "out" | "low" | "have" | "not_sure";

export interface Stock {
  key: string;
  name: string;
  item: KitchenItem | null;
  status: StockStatus;
  last: KitchenEvent; // the newest thing heard
  proof: KitchenEvent; // the line the status rests on
  left_g: number | null; // private: never shown to anyone as a fact
  unsure_g: number; // one standard deviation
  rate: number; // this home's use against the recipes: 1.3 is 30% more
  learned: number; // how many times it ran down and taught Sorted something
  right: number; // of the last few reports, how many Sorted had guessed
  reports: number;
  use_by: IsoDate | null; // when the oldest of it is past its best
}

export type Verdict = "there" | "buy" | "ask";

const DAY = 86_400_000;
const RECENT = 6; // reports that count towards trust
const START_UNSURE = 0.45; // of the rate, before anything is learned
const SPOT_CHECK_DAYS = 21;

/** Tea and coffee: a cup at breakfast is the daily use already counted (`daily_g`), not more on top of it. */
export const DRINKS: ReadonlySet<string> = new Set(["tea", "coffee"]);
const drunkDaily = (i: KitchenItem | null) => Boolean(i?.daily_g && DRINKS.has(i.id));

export const kitchenKey = (i: { item_id: string | null; name: string }) => i.item_id ?? i.name.toLowerCase();

/** Chance that a bell curve with this middle and width is above zero. */
function chanceAbove(middle: number, width: number): number {
  if (width <= 0) return middle > 0 ? 1 : middle < 0 ? 0 : 0.5;
  const z = middle / width / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * Math.abs(z));
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

const middleOf = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Over all items: how often Sorted felt sure something was there, and was right. */
interface HomeRecord {
  sure: number;
  right: number;
}

/** One item's running guess while walking its diary. */
class Guess {
  known = false; // has anything ever said how much there is?
  left = 0;
  amountVar = 0; // from not knowing how much was bought or left
  usedSince = 0; // at the current rate, since the last time we knew
  expected = 0; // the same at the recipes' rate
  startedWith = 0; // what there was to use since the last time we knew
  rate = 1;
  rateVar = START_UNSURE ** 2;
  learned = 0;
  hits: boolean[] = [];
  buys: number[] = [];
  batches: { g: number; at: number }[] = [];
  outAt: number | null = null;
  heardAt = 0;
  private there = 1; // not followed by amount: chance some is left
  private at: number;

  constructor(readonly item: KitchenItem | null, readonly eaters: number, start: number, readonly home: HomeRecord) {
    this.at = start;
  }

  /** Something typed by hand isn't in the catalog: there or not. */
  get track(): Track {
    return this.item?.track ?? "yesno";
  }
  get daily() {
    return (this.item?.daily_g ?? 0) * this.eaters;
  }
  get usualBuy() {
    return middleOf(this.buys) ?? this.item?.buy_g ?? 500;
  }
  get width() {
    return Math.sqrt(this.amountVar + this.usedSince ** 2 * this.rateVar);
  }

  take(atRecipeRate: number) {
    if (this.track !== "amount") {
      // Most of a usual buy: probably all gone. A little of it: probably some left.
      const share = atRecipeRate / this.usualBuy;
      this.there *= share >= 0.4 ? 0.3 : 1 - share * 0.8;
      return;
    }
    this.expected += atRecipeRate;
    const g = atRecipeRate * this.rate;
    this.usedSince += g;
    this.left -= g;
    let rest = g;
    while (rest > 0 && this.batches.length) {
      const b = this.batches[0]!;
      const x = Math.min(b.g, rest);
      b.g -= x;
      rest -= x;
      if (b.g <= 0.01) this.batches.shift();
    }
  }

  /** Let the days pass, using up the daily amount. */
  until(t: number) {
    if (t > this.at) {
      if (this.known && this.daily && this.left > 0) this.take((this.daily * (t - this.at)) / DAY);
      this.at = t;
    }
  }

  /** Chance it hasn't been used up, leaving aside whether it is still good. */
  enough(need: number): number {
    return this.track === "amount" ? chanceAbove(this.left - need, Math.max(this.width, need * 0.15, 1)) : this.there;
  }

  /** Chance there is at least this much, still good to eat. */
  chance(need: number, t: number): number {
    if (!this.known) return 0.5;
    if (this.outAt !== null) {
      // Said to be finished. After a few days somebody may well have bought some nearby.
      return Math.min(0.5, ((t - this.outAt) / DAY) * 0.1);
    }
    const enough = this.enough(need);
    if (this.track !== "amount") return enough * this.good(t);
    return enough * this.good(t) + (1 - enough) * 0.03;
  }

  /** Chance the newest of it is still good: about even on the day it is due, near nil at twice that. */
  good(t: number): number {
    const keeps = this.item?.keeps_days;
    const newest = this.batches.at(-1);
    if (!keeps || !newest) return 1;
    return 1 / (1 + Math.exp(((t - newest.at) / DAY / keeps - 1.25) * 7));
  }

  /** The truth came in: compare with the guess and move this home's rate towards it. */
  private learn(really: number, doubt: number) {
    if (!this.known || this.expected < this.usualBuy * 0.15) return;
    const ratio = Math.min(3, Math.max(0.33, really / this.expected));
    const noise = doubt ** 2 + this.amountVar / Math.max(this.startedWith, 1) ** 2;
    const pull = this.rateVar / (this.rateVar + noise);
    this.rate = Math.exp(Math.log(this.rate) + pull * (Math.log(ratio) - Math.log(this.rate)));
    this.rateVar = Math.max(0.12 ** 2, (1 - pull) * this.rateVar + 0.01);
    this.learned++;
  }

  private reset(left: number, unsure: number, t: number, bought = t) {
    this.known = true;
    this.left = left;
    this.startedWith = left;
    this.amountVar = unsure ** 2;
    this.usedSince = 0;
    this.expected = 0;
    this.batches = left > 0 ? [{ g: left, at: bought }] : [];
  }

  private score(there: boolean, need: number, t: number) {
    if (!this.known) return;
    const c = this.chance(need, t);
    this.hits.push(c >= 0.5 === there);
    // How this home does whenever Sorted felt sure, over every item: a new item borrows it.
    if (c >= 0.85) this.home.sure++, there && this.home.right++;
    if (this.hits.length > RECENT) this.hits.shift();
  }

  /** A food not followed by amount: no weights, nothing to learn. */
  private hearSimple(e: KitchenEvent, t: number) {
    const fresh = (at: number) => {
      this.there = 0.97;
      this.batches = [{ g: 1, at }];
    };
    if (e.what === "used") {
      if (this.outAt !== null && t - this.outAt < 1.5 * DAY) return; // that was the last of it
      if (this.known && (this.outAt !== null || this.there < 0.3 || this.good(t) < 0.3)) {
        fresh(t); // somebody bought some, and we can't say how much is left
        this.there = 0.5;
        this.outAt = null;
      } else if (this.known) this.take(e.amount_g ?? this.usualBuy * 0.1);
      this.heardAt = t;
      return;
    }
    if (e.what === "seen") this.score(true, 0, t);
    if (e.what === "out") this.score(false, 0, t);
    if (e.what === "bought" || !this.known || this.outAt !== null || this.good(t) < 0.5) fresh(t);
    else if (e.what === "seen") this.there = 0.97;
    this.known = true;
    this.outAt = e.what === "out" ? t : null;
    this.heardAt = t;
  }

  hear(e: KitchenEvent) {
    const t = Date.parse(e.at);
    this.until(t);
    if (this.track !== "amount") return this.hearSimple(e, t);
    switch (e.what) {
      case "bought": {
        const g = e.amount_g ?? this.usualBuy;
        if (e.amount_g) this.buys.push(e.amount_g);
        if (this.known && this.outAt === null && this.good(t) > 0.5 && this.startedWith > g * 0.5 && !((this.item?.keeps_days ?? Infinity) < 15)) {
          // Nobody said it was low, but people buy the next pack when this one is nearly finished.
          const before = this.learned;
          this.learn(this.startedWith * 0.9, 0.4);
          if (this.learned > before) this.reset(Math.min(Math.max(this.left, 0), this.startedWith * 0.25), this.startedWith * 0.12, t, this.batches[0]?.at ?? t);
        }
        // Never heard of before, or the guess had run dry: this pack is all we can vouch for.
        if (!this.known || this.left <= 0 || this.good(t) < 0.3) this.reset(0, this.known ? 0 : g * 0.2, t);
        this.left += g;
        this.startedWith += g;
        this.amountVar += (e.amount_g ? g * 0.03 : g * 0.35) ** 2;
        this.batches.push({ g, at: t });
        this.outAt = null;
        this.heardAt = t;
        break;
      }
      case "used": {
        const need = e.amount_g ?? this.usualBuy * 0.1;
        // Said to be short this morning and cooked with today: that was the last of it.
        if (this.outAt !== null && t - this.outAt < 1.5 * DAY) break;
        // Cooked with, though we thought it was finished: somebody bought some. We can't say how much is left.
        if (this.known && (this.outAt !== null || this.left < need * 0.5 || this.good(t) < 0.3)) {
          this.reset(this.usualBuy * 0.15, this.usualBuy * 0.25, t);
          this.outAt = null;
        } else if (this.known && !drunkDaily(this.item)) this.take(need);
        this.heardAt = t; // it was in the pot, so it was there
        break;
      }
      case "seen": {
        const need = e.amount_g ?? this.usualBuy * 0.1;
        this.score(true, need, t);
        // First time: fresh food was there for this meal, and that is all it proves. A dal jar is likely half full.
        if (!this.known) this.item?.keeps_days ? this.reset(need * 1.1, need * 0.4, t) : this.reset(Math.max(need * 1.5, this.usualBuy * 0.5), this.usualBuy * 0.35, t);
        else if (this.outAt !== null || this.good(t) < 0.3) this.reset(Math.max(need * 1.2, this.usualBuy * 0.8), this.usualBuy * 0.3, t); // someone bought some and didn't say
        else if (this.left < need) {
          // More left than we thought: this home uses less, or bought a little on the side.
          this.learn(Math.max(this.startedWith - need, this.expected * 0.33), 0.5);
          this.reset(need * 1.3, need * 0.5, t, this.batches[0]?.at ?? t);
        }
        this.outAt = null;
        this.heardAt = t;
        break;
      }
      case "low": {
        const left = this.usualBuy * 0.15;
        if (this.startedWith > left) this.learn(this.startedWith - left, 0.35);
        this.reset(left, left * 0.6, t, this.batches[0]?.at ?? t);
        this.outAt = null;
        this.heardAt = t;
        break;
      }
      case "out": {
        this.score(false, e.amount_g ?? this.usualBuy * 0.05, t);
        // Food past its best may have been thrown away, which says nothing about the rate.
        // "Out" at a check means less than the meal needs, so up to that much may still be there.
        // Learn only if our guess falls outside what that allows.
        const least = Math.max(0, this.startedWith - (e.amount_g ?? 0) * this.rate);
        const really = Math.min(this.startedWith, Math.max(least, this.expected * this.rate));
        if (this.outAt === null && this.good(t) > 0.5) this.learn(really, 0.25);
        this.reset(0, 0, t);
        this.outAt = t;
        this.heardAt = t;
        break;
      }
    }
  }
}

function walk(facts: KitchenFacts, now: Date): Map<string, { name: string; item: KitchenItem | null; events: KitchenEvent[]; guess: Guess }> {
  const items = new Map(facts.items.map((i) => [i.id, i]));
  const all = new Map<string, { name: string; item: KitchenItem | null; events: KitchenEvent[]; guess: Guess }>();
  const home: HomeRecord = { sure: 0, right: 0 };
  for (const e of facts.events.filter((e) => Date.parse(e.at) <= now.getTime()).sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id - b.id)) {
    const key = kitchenKey(e);
    let x = all.get(key);
    if (!x) {
      const item = (e.item_id && items.get(e.item_id)) || null;
      x = { name: item?.name ?? e.name, item, events: [], guess: new Guess(item, facts.eaters, Date.parse(e.at), home) };
      all.set(key, x);
    }
    x.events.push(e);
    x.guess.hear(e);
  }
  return all;
}

const lastOf = (events: KitchenEvent[], ...what: KitchenWhat[]) => events.filter((e) => what.includes(e.what)).at(-1);

/** Everything the diary has heard of, and what Sorted can honestly say about it now. */
export function stockNow(facts: KitchenFacts, now: Date): Stock[] {
  const t = now.getTime();
  return [...walk(facts, now)].map(([key, { name, item, events, guess: g }]) => {
    g.until(t);
    const last = events.at(-1)!;
    const said = lastOf(events, "bought", "seen", "low", "out");
    let status: StockStatus;
    if (!said) status = "not_sure"; // cooked with, but nobody ever said it was there
    else if (said.what === "out") status = g.chance(1, t) >= 0.4 ? "not_sure" : "out";
    else if (g.chance(g.usualBuy * 0.05, t) < 0.7) status = "not_sure";
    else status = said.what === "low" ? "low" : "have";
    const oldest = g.batches[0];
    return {
      key, name, item, status, last,
      proof: said ?? last,
      left_g: g.known && g.track === "amount" ? Math.max(0, g.left) : null,
      unsure_g: g.width,
      rate: g.rate,
      learned: g.learned,
      right: g.hits.filter(Boolean).length,
      reports: g.hits.length,
      use_by: status !== "out" && item?.keeps_days && oldest ? addDays(ist(new Date(oldest.at)).date, item.keeps_days) : null,
    };
  });
}

/**
 * May Sorted act on its guess without asking? Either it has been right about this item often enough,
 * or it is usually right in this home when it feels sure and hasn't just been wrong about this item.
 * Someone still looks at each item now and then, so a wrong guess can't go on for ever.
 */
function trusted(g: Guess, t: number): boolean {
  if (t - g.heardAt > SPOT_CHECK_DAYS * DAY) return false;
  const right = g.hits.filter(Boolean).length;
  if (g.hits.length >= 3 && right / g.hits.length >= 0.8) return true;
  return g.home.sure >= 20 && g.home.right / g.home.sure >= 0.9 && !g.hits.slice(-2).includes(false);
}

export interface NeedAnswer extends KitchenNeed {
  verdict: Verdict;
  chance: number; // that there is enough, 0 to 1
}

/**
 * For the meals ahead: what is there, what to buy, and the few things worth asking the cook about.
 * Earlier meals use food up first. Everyday masalas are never asked about.
 */
export function answerNeeds(facts: KitchenFacts, now: Date): NeedAnswer[] {
  const all = walk(facts, now);
  const items = new Map<string | null, KitchenItem>(facts.items.map((i) => [i.id, i]));
  const order: Record<Meal, number> = { breakfast: 0, lunch: 1, dinner: 2 };
  const hour: Record<Meal, string> = { breakfast: "08:00", lunch: "12:00", dinner: "19:00" };
  return [...facts.needs]
    .sort((a, b) => a.date.localeCompare(b.date) || order[a.meal] - order[b.meal])
    .map((n) => {
      const x = all.get(kitchenKey(n));
      if (!x) return { ...n, verdict: (items.get(n.item_id)?.everyday ? "there" : "ask") as Verdict, chance: 0.5 };
      const g = x.guess;
      const t = Math.max(now.getTime(), Date.parse(`${n.date}T${hour[n.meal]}:00+05:30`));
      const need = n.grams ?? g.usualBuy * 0.1;
      g.until(t);
      const chance = g.chance(need, t);
      let verdict: Verdict = "ask";
      if (g.outAt !== null && t - g.outAt < 2 * DAY) verdict = "buy"; // someone just said it ran out
      else if (g.track === "no") verdict = "there"; // a jar or packet, heard of before: only what someone says
      else if (x.item?.everyday) verdict = chance < 0.3 ? "buy" : "there";
      else if (trusted(g, t)) verdict = chance >= 0.75 ? "there" : chance <= 0.25 ? "buy" : "ask";
      if (g.known && !drunkDaily(g.item)) g.take(need);
      return { ...n, verdict, chance };
    });
}

export interface BuySoon {
  key: string;
  name: string;
  finishes: IsoDate; // the day it probably runs out or goes off
  buy_by: IsoDate; // the day before it gets doubtful
  why: "runs_out" | "goes_off";
  sure: boolean; // Sorted has been right about this item often enough to act on it
}

/** What will probably finish in the next days, from the planned meals and this home's own pace. */
export function buySoon(facts: KitchenFacts, now: Date, days = 7): BuySoon[] {
  const t0 = now.getTime();
  const today = ist(now).date;
  const out: BuySoon[] = [];
  const since = t0 - 28 * DAY;
  for (const [key, x] of walk(facts, now)) {
    const g = x.guess;
    g.until(t0);
    if (!g.known || g.outAt !== null || g.track === "no") continue;
    const used = x.events.filter((e) => e.what === "used" && Date.parse(e.at) > since);
    const span = Math.max(7, Math.min(28, (t0 - Date.parse(x.events[0]!.at)) / DAY));
    const pace = used.reduce((s, e) => s + (e.amount_g ?? 0), 0) / span;
    const planned = facts.needs.filter((n) => kitchenKey(n) === key);
    const lastPlanned = facts.needs.reduce((d, n) => (n.date > d ? n.date : d), today);
    if (!g.daily && !pace && !planned.length) continue; // nobody uses it: no reason to buy it again
    const least = g.usualBuy * 0.03;
    let doubtful: IsoDate | null = null;
    for (let d = 0; d <= days; d++) {
      const date = addDays(today, d);
      const t = Math.max(t0, Date.parse(`${date}T21:00:00+05:30`));
      const need = drunkDaily(g.item) ? 0 : date <= lastPlanned ? planned.filter((n) => n.date === date).reduce((s, n) => s + (n.grams ?? 0), 0) : pace;
      g.until(t);
      if (need > 0) g.take(need);
      const c = g.chance(least, t);
      if (c < 0.75 && !doubtful) doubtful = date;
      if (c < 0.5) {
        const before = addDays(doubtful!, -1);
        out.push({ key, name: x.name, finishes: date, buy_by: before < today ? today : before, why: g.enough(least) >= 0.5 ? "goes_off" : "runs_out", sure: trusted(g, t0) });
        break;
      }
    }
  }
  return out.sort((a, b) => a.finishes.localeCompare(b.finishes) || a.name.localeCompare(b.name));
}
