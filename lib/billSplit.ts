import { roundCents } from '@/lib/calculations';
import { allocateCents, splitCents } from '@/lib/funding';

// The bill calculator: who pays what of a bill with items, tax and tip. Pure and cent-exact
// (the parts always add up to the total), so any form can use it with
// components/BillCalculator.tsx.
//   • An item shared by several people is split equally between them.
//   • Discount and fees are spread in proportion to what each person had.
//   • Tax is worked out after the discount: a rate per item, or a dollar amount spread in
//     proportion. Prices may already include it.
//   • Tip is split equally between the people who had something.

export type Unit = '%' | '$';
/** One item, or one person's subtotal. Numbers are kept as typed. */
export type BillLine = { id: string; label: string; price: string; people: string[]; /** Own tax rate; '' = the bill's. */ taxRate: string };
export type Bill = {
  lines: BillLine[];
  tax: string; taxUnit: Unit; taxIncluded: boolean;
  tip: string; tipUnit: Unit; /** Percent tip on the amount with tax instead of before it. */ tipAfterTax: boolean;
  discount: string; discountUnit: Unit;
  fee: string;
};
export type BillRow = { id: string; items: number; /** Fees minus discount. */ other: number; tax: number; tip: number; total: number };
export type BillResult = {
  rows: BillRow[];
  subtotal: number; discount: number; fee: number;
  /** Tax added on top (0 when prices include it). */ tax: number;
  tip: number; total: number;
  /** Price of items nobody was picked for: they are in no one's part yet. */
  unassigned: number;
  error?: 'discountOver';
};

/** What a person typed as a number: "12,5" and "12.5" are the same; anything else is 0. */
export function typedNumber(s: string): number {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
/** Keep only what can be part of an amount, as it is typed. */
export const amountText = (s: string) => {
  const [whole, ...rest] = s.replace(/,/g, '.').replace(/[^0-9.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 3)}` : whole;
};

/** One empty line per person: typing each person's subtotal is the quickest way in. */
export const emptyBill = (people: string[]): Bill => ({
  lines: people.map((p) => ({ id: p, label: '', price: '', people: [p], taxRate: '' })),
  tax: '', taxUnit: '%', taxIncluded: false, tip: '', tipUnit: '$', tipAfterTax: false, discount: '', discountUnit: '$', fee: '',
});

const sum = (xs: number[]) => roundCents(xs.reduce((s, x) => s + x, 0));

export function calcBill(bill: Bill, people: string[]): BillResult {
  const cells: { person: string; gross: number; rate: number }[] = [];
  let unassigned = 0;
  bill.lines.forEach((line, n) => {
    const price = roundCents(typedNumber(line.price));
    if (!price) return;
    const who = people.filter((p) => line.people.includes(p));
    if (!who.length) { unassigned = roundCents(unassigned + price); return; }
    const parts = splitCents(price, who.length);
    const rate = typedNumber(line.taxRate.trim() ? line.taxRate : bill.tax);
    // The spare cent of a shared item goes to someone else each time.
    who.forEach((person, i) => cells.push({ person, gross: parts[(i + n) % who.length], rate }));
  });
  const gross = cells.map((c) => c.gross);
  const subtotal = sum(gross);
  const wanted = roundCents(bill.discountUnit === '%' ? (subtotal * typedNumber(bill.discount)) / 100 : typedNumber(bill.discount));
  const error = wanted > subtotal && subtotal > 0 ? 'discountOver' as const : undefined;
  const cuts = allocateCents(Math.min(wanted, subtotal), gross);
  const net = gross.map((g, i) => roundCents(g - cuts[i]));

  // Tax of each part. One rate is worked out on everything it covers, then spread, so no cent is lost to rounding per person.
  let taxes = net.map(() => 0);
  if (bill.taxUnit === '$') taxes = allocateCents(roundCents(typedNumber(bill.tax)), net);
  else {
    for (const rate of new Set(cells.map((c) => c.rate))) {
      const base = net.map((x, i) => (cells[i].rate === rate ? x : 0));
      const all = sum(base);
      const tax = roundCents(bill.taxIncluded ? all - all / (1 + rate / 100) : (all * rate) / 100);
      allocateCents(tax, base).forEach((x, i) => { taxes[i] += x; });
    }
  }
  const taxFound = sum(taxes);
  const added = bill.taxIncluded ? 0 : taxFound;
  const beforeTax = roundCents(sum(net) - (bill.taxIncluded ? taxFound : 0));
  const tip = roundCents(bill.tipUnit === '%' ? ((bill.tipAfterTax ? beforeTax + taxFound : beforeTax) * typedNumber(bill.tip)) / 100 : typedNumber(bill.tip));

  const of = (values: number[], person: string) => sum(values.filter((_, i) => cells[i].person === person));
  const items = people.map((p) => of(gross, p));
  const inBill = people.filter((_, i) => items[i] > 0);
  const tips = splitCents(tip, inBill.length);
  const fees = allocateCents(roundCents(typedNumber(bill.fee)), items);
  const rows = people.map((id, i) => {
    const row = { id, items: items[i], other: roundCents(fees[i] - of(cuts, id)), tax: bill.taxIncluded ? 0 : of(taxes, id), tip: tips[inBill.indexOf(id)] ?? 0 };
    return { ...row, total: sum([row.items, row.other, row.tax, row.tip]) };
  });
  return { rows, subtotal, discount: sum(cuts), fee: sum(fees), tax: added, tip: sum(tips), total: sum(rows.map((r) => r.total)), unassigned, ...(error ? { error } : {}) };
}
