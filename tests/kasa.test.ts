import { describe, expect, it } from "vitest";
import {
  expectedCash,
  expensesByMethod,
  moneyByMethod,
  openingFrom,
  shiftStart,
  totalOf,
  type PayRow,
} from "@/lib/kasa";

const d = (s: string) => new Date(`2026-12-${s}:00Z`);

const row = (over: Partial<PayRow>): PayRow => ({
  price: null,
  prepayment: null,
  prepaidAt: null,
  paidAt: null,
  paymentMethod: null,
  prepaymentMethod: null,
  ...over,
});

/**
 * Той самий розрахунок, що SQL у getMoney (src/db/adminStats.ts), рядок у рядок:
 * решта (ціна − внесена передоплата) у день оплати + передоплата в день, коли внесли.
 */
function getMoneyRevenue(rows: PayRow[], from: Date, to?: Date): number {
  const inside = (x: Date | null) => x !== null && x >= from && (to === undefined || x < to);
  let sum = 0;
  for (const r of rows) {
    if (inside(r.paidAt)) sum += (r.price ?? 0) - (r.prepaidAt !== null ? (r.prepayment ?? 0) : 0);
    if (inside(r.prepaidAt)) sum += r.prepayment ?? 0;
  }
  return sum;
}

const ROWS: PayRow[] = [
  // Передоплата готівкою 1-го, решта карткою 5-го
  row({ price: 1500, prepayment: 500, prepaidAt: d("01T09:00"), prepaymentMethod: "cash", paidAt: d("05T15:00"), paymentMethod: "card" }),
  // Старий запис: способу немає ні в чому
  row({ price: 900, prepayment: 300, prepaidAt: d("02T10:00"), paidAt: d("03T10:00") }),
  // Вписана сума передоплати без відмітки «внесено» — грошима ще не була
  row({ price: 700, prepayment: 200, paidAt: d("04T12:00"), paymentMethod: "transfer" }),
  // Лише передоплата, ремонт ще не оплачено
  row({ price: 2000, prepayment: 1000, prepaidAt: d("06T11:00"), prepaymentMethod: "transfer" }),
];

describe("moneyByMethod", () => {
  it("передоплата й решта — кожна своїм способом і у свій день", () => {
    expect(moneyByMethod(ROWS, d("01T00:00"), d("02T00:00"))).toEqual({ cash: 500, card: 0, transfer: 0, none: 0 });
    expect(moneyByMethod(ROWS, d("05T00:00"), d("06T00:00"))).toEqual({ cash: 0, card: 1000, transfer: 0, none: 0 });
  });

  it("старі записи без способу — «не вказано»", () => {
    expect(moneyByMethod(ROWS, d("02T00:00"), d("04T00:00"))).toEqual({ cash: 0, card: 0, transfer: 0, none: 900 });
  });

  it("за способами + «не вказано» = getMoney на будь-якому проміжку", () => {
    const ranges: [Date, Date | undefined][] = [
      [d("01T00:00"), undefined],
      [d("01T00:00"), d("03T00:00")],
      [d("02T12:00"), d("05T16:00")],
      [d("04T00:00"), d("07T00:00")],
      [d("06T11:00"), d("06T11:01")],
    ];
    for (const [from, to] of ranges) {
      expect(totalOf(moneyByMethod(ROWS, from, to))).toBe(getMoneyRevenue(ROWS, from, to));
    }
  });
});

describe("зміна", () => {
  it("формула: розмін + готівка від клієнтів − готівкові витрати − забрали з каси", () => {
    expect(expectedCash({ opening: 500, cashIn: 2000, cashSpent: 300, collected: 1000 })).toBe(1200);
    expect(expectedCash({ opening: 0, cashIn: 0, cashSpent: 0, collected: 0 })).toBe(0);
  });

  it("гроші між змінами не губляться: рахуємо від закриття попередньої", () => {
    const prevClosed = d("03T20:00");
    const opened = d("04T10:00");
    // Оплатили готівкою о 09:00, коли зміну ще не відкрили
    const between = [row({ price: 800, paidAt: d("04T09:00"), paymentMethod: "cash" })];
    const from = shiftStart(opened, prevClosed);
    expect(from).toEqual(prevClosed);
    expect(moneyByMethod(between, from, d("04T18:00")).cash).toBe(800);
  });

  it("перша зміна — від свого відкриття: старі гроші в неї не потрапляють", () => {
    const opened = d("04T10:00");
    const before = [row({ price: 800, paidAt: d("04T09:00"), paymentMethod: "cash" })];
    expect(shiftStart(opened, null)).toEqual(opened);
    expect(moneyByMethod(before, shiftStart(opened, null), d("04T18:00")).cash).toBe(0);
  });

  it("розмін — що лишилось у касі минулого разу; змін не було — вписує власник", () => {
    expect(openingFrom({ countedCash: 700 })).toBe(700);
    expect(openingFrom({ countedCash: 0 })).toBe(0);
    expect(openingFrom(null)).toBeNull();
  });

  it("витрати: готівкові окремо від тих, де способу немає", () => {
    expect(
      expensesByMethod([
        { amount: 300, method: "cash" },
        { amount: 100, method: "card" },
        { amount: 50, method: null },
      ]),
    ).toEqual({ cash: 300, card: 100, transfer: 0, none: 50 });
  });
});
