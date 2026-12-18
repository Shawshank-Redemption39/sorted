// Paying the cook, the family's side. Money never passes through Sorted: these rules only
// decide which month is due, when to remind, and what to put on the UPI QR.

import type { HomePay, IsoDate, PayMonth } from "../../../shared/src/index.ts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The first day of the month a date is in: "2026-12-18" → "2026-12-01". */
export function monthOf(date: IsoDate): IsoDate {
  return `${date.slice(0, 7)}-01`;
}

export function previousMonth(month: IsoDate): IsoDate {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
}

export function monthName(month: IsoDate): string {
  return MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
}

export function shortMonth(month: IsoDate): string {
  return SHORT[Number(month.slice(5, 7)) - 1] ?? month;
}

/** Remind for the month just ended during the first week of the next one. */
export const REMIND_DAYS = 7;

export interface PayDue {
  month: PayMonth; // the month to pay for
  remind: boolean; // show the reminder on Today
  early: boolean; // paying for the month still going on
}

/**
 * The month to pay now. Last month while it is unpaid (and there was work or a set amount),
 * otherwise this month, which can be paid early. Null when there is no amount to pay.
 */
export function payDue(pay: HomePay | null | undefined, today: IsoDate): PayDue | null {
  if (!pay || pay.monthly_inr === null) return null;
  const thisMonth = monthOf(today);
  const last = pay.months.find((m) => m.month === previousMonth(thisMonth));
  const unpaid = (m: PayMonth) => !m.paid_at && !m.received_at;
  if (last && unpaid(last) && (last.days_worked > 0 || last.amount_inr !== null)) {
    return { month: last, remind: Number(today.slice(8, 10)) <= REMIND_DAYS || last.days_worked > 0, early: false };
  }
  const now = pay.months.find((m) => m.month === thisMonth);
  if (now && unpaid(now)) return { month: now, remind: false, early: true };
  return null;
}

/** The note on the payment: "Sorted · Sharma · Dec". Short, so every UPI app keeps it. */
export function payNote(homeName: string, month: IsoDate): string {
  const home = homeName.replace(/\s+(ghar|home|house|family)$/i, "").trim();
  return `Sorted · ${home} · ${shortMonth(month)}`.slice(0, 50);
}

/**
 * A UPI payment link (the same text a UPI QR holds). With an amount for the QR; without one
 * for "open my UPI app", because pre-filled amounts to a person are often refused above about ₹2,000.
 */
export function upiLink(upiId: string, payee: string, opts: { amount?: number | null; note?: string } = {}): string {
  const q: string[] = [`pa=${encodeURIComponent(upiId)}`, `pn=${encodeURIComponent(payee)}`];
  if (opts.amount) q.push(`am=${opts.amount.toFixed(2)}`);
  q.push("cu=INR");
  if (opts.note) q.push(`tn=${encodeURIComponent(opts.note)}`);
  return `upi://pay?${q.join("&")}`;
}

export function rupeesText(n: number): string {
  return `₹${n.toLocaleString("en-IN")}`;
}
