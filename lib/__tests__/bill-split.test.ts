import { describe, expect, it } from 'vitest';
import { amountText, calcBill, emptyBill, type Bill, type BillLine } from '@/lib/billSplit';
import { fillShares } from '@/lib/funding';

const who = ['me', 'an', 'binh'];
const line = (price: string, people: string[], taxRate = ''): BillLine => ({ id: price + people.join(), label: '', price, people, taxRate });
const bill = (lines: BillLine[], over: Partial<Bill> = {}): Bill => ({ ...emptyBill(who), lines, ...over });
const each = [line('30', ['me']), line('50', ['an']), line('40', ['binh'])];
const totals = (b: Bill) => { const r = calcBill(b, who); return [...r.rows.map((x) => x.total), r.total]; };

describe('bill calculator', () => {
  it('me 30, An 50, Bình 40, tax 10%, tip 18', () => {
    const b = bill(each, { tax: '10', tip: '18' });
    expect(totals(b)).toEqual([39, 61, 50, 150]);
    expect(calcBill(b, who).rows[1]).toEqual({ id: 'an', items: 50, other: 0, tax: 5, tip: 6, total: 61 });
  });
  it('a different tax for one person', () => expect(totals(bill([each[0], each[1], line('40', ['binh'], '20')], { tax: '10', tip: '18' }))).toEqual([39, 61, 54, 154]));
  it('an item with its own 0% tax', () => expect(totals(bill([each[0], each[1], line('40', ['binh'], '0')], { tax: '10' }))).toEqual([33, 55, 40, 128]));
  it('shares an item equally', () => expect(totals(bill([line('30', who), line('10', ['an'])]))).toEqual([10, 20, 10, 40]));
  it('gives the spare cents of shared items to different people', () => {
    expect(totals(bill([line('10', who)]))).toEqual([3.34, 3.33, 3.33, 10]);
    expect(totals(bill([line('10', who), line('10', who), line('10', who)]))).toEqual([10, 10, 10, 30]);
  });
  it('tax in dollars goes by what each had', () => expect(totals(bill(each, { tax: '12', taxUnit: '$' }))).toEqual([33, 55, 44, 132]));
  it('tax already in the prices adds nothing', () => {
    const r = calcBill(bill(each, { tax: '10', taxIncluded: true, tip: '20', tipUnit: '%' }), who);
    expect([r.tax, r.tip, r.total]).toEqual([0, 21.82, 141.82]); // tip on 109.09 before tax
  });
  it('percent tip before or after tax', () => {
    expect(calcBill(bill(each, { tax: '10', tip: '20', tipUnit: '%' }), who).tip).toBe(24);
    expect(calcBill(bill(each, { tax: '10', tip: '20', tipUnit: '%', tipAfterTax: true }), who).tip).toBe(26.4);
  });
  it('discount first, then tax; fees by what each had', () => {
    expect(totals(bill(each, { discount: '12', tax: '10' }))).toEqual([29.7, 49.5, 39.6, 118.8]);
    expect(totals(bill(each, { discount: '10', discountUnit: '%' }))).toEqual([27, 45, 36, 108]);
    expect(totals(bill(each, { fee: '12' }))).toEqual([33, 55, 44, 132]);
    expect(calcBill(bill(each, { discount: '121' }), who).error).toBe('discountOver');
  });
  it('someone at 0 pays no tip', () => expect(totals(bill([each[0], each[1], line('0', ['binh'])], { tip: '10' }))).toEqual([35, 55, 0, 90]));
  it('reports items nobody was picked for', () => expect(calcBill(bill([...each, line('7.5', [])]), who)).toMatchObject({ unassigned: 7.5, total: 120 }));
  it('nothing typed is nothing', () => expect(calcBill(emptyBill(who), who)).toMatchObject({ total: 0, unassigned: 0 }));

  it('always adds up to the cent', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let k = 0; k < 3000; k++) {
      const lines = Array.from({ length: 1 + rnd(6) }, () => line(String(rnd(9999) / 100), who.filter(() => rnd(2)), rnd(3) ? '' : String(rnd(25))));
      const r = calcBill(bill(lines, { tax: String(rnd(2000) / 100), taxUnit: rnd(4) ? '%' : '$', taxIncluded: !rnd(3), tip: String(rnd(3000) / 100), tipUnit: rnd(2) ? '%' : '$', discount: String(rnd(300) / 100), fee: String(rnd(500) / 100) }), who);
      const cents = (x: number) => Math.round(x * 100);
      expect(r.rows.reduce((s, x) => s + cents(x.total), 0)).toBe(cents(r.total));
      expect(cents(r.total)).toBe(cents(r.subtotal) - cents(r.discount) + cents(r.fee) + cents(r.tax) + cents(r.tip));
      for (const x of r.rows) expect(x.total).toBeGreaterThanOrEqual(0);
    }
  });
  it('reads typed numbers', () => expect(['12,5', '1a2', '1.2.3', '5.'].map(amountText)).toEqual(['12.5', '12', '1.23', '5.']));
});

describe('parts of a bill', () => {
  it('a blank box is an equal part of what is left; 0 is not part of it', () => {
    expect(fillShares(120, [null, 50, 40])).toEqual({ shares: [30, 50, 40], sum: 90, left: 0 });
    expect(fillShares(100, [null, null, null]).shares).toEqual([33.34, 33.33, 33.33]);
    expect(fillShares(100, [null, 0, null]).shares).toEqual([50, 0, 50]);
  });
  it('says what does not add up', () => {
    expect(fillShares(120, [20, 50, 40]).left).toBe(10);
    expect(fillShares(80, [null, 50, 40]).left).toBe(-10);
    expect(fillShares(90, [null, 50, 40])).toMatchObject({ shares: [0, 50, 40], left: 0 });
  });
});
