import { describe, expect, it } from "vitest";
import { recordsToday, type MoneyState } from "@/lib/moneyFix";

const PAID: MoneyState = {
  price: 1500,
  partsCost: 600,
  prepayment: 500,
  prepaymentMethod: "cash",
  paymentMethod: "cash",
  paid: true,
};

describe("recordsToday — попередження «запишеться на сьогодні»", () => {
  it("«оплачено» ні → так — попереджаємо", () => {
    expect(recordsToday({ ...PAID, paid: false }, PAID)).toBe(true);
  });

  it("нова передоплата, якої не було — попереджаємо", () => {
    expect(recordsToday({ ...PAID, prepayment: null, prepaymentMethod: null }, PAID)).toBe(true);
  });

  it("змінили суму чи спосіб уже записаних грошей — дата стара, не попереджаємо", () => {
    expect(recordsToday(PAID, { ...PAID, price: 1700, prepayment: 300, paymentMethod: "card" })).toBe(false);
  });

  it("зняли «оплачено» чи прибрали передоплату — не попереджаємо", () => {
    expect(recordsToday(PAID, { ...PAID, paid: false })).toBe(false);
    expect(recordsToday(PAID, { ...PAID, prepayment: null, prepaymentMethod: null })).toBe(false);
  });
});
