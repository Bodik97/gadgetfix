import { and, desc, eq, gte, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { expectedCash, expensesByMethod, moneyByMethod, shiftStart, type ByMethod, type PayRow } from "@/lib/kasa";
import { getDb } from "./index";
import { cashShifts, expenses, leads, type CashShift } from "./schema";

const payColumns = {
  price: leads.price,
  prepayment: leads.prepayment,
  prepaidAt: leads.prepaidAt,
  paidAt: leads.paidAt,
  paymentMethod: leads.paymentMethod,
  prepaymentMethod: leads.prepaymentMethod,
};

const within = (column: PgColumn, from: Date, to?: Date) =>
  to ? and(gte(column, from), lt(column, to)) : gte(column, from);

/** Заявки, де за проміжок зайшли гроші: передоплата або решта */
async function payRows(from: Date, to: Date | undefined, ownOnly: boolean): Promise<PayRow[]> {
  const moved = or(within(leads.prepaidAt, from, to), within(leads.paidAt, from, to));
  return getDb()
    .select(payColumns)
    .from(leads)
    .where(ownOnly ? and(eq(leads.channel, "own"), moved) : moved);
}

/**
 * Оплачене за проміжок за способами — ті самі заявки й правила, що в
 * getMoney (обидва канали), тож разом із «не вказано» сума збігається з ним.
 */
export async function getMoneyByMethod(from: Date, to?: Date): Promise<ByMethod> {
  return moneyByMethod(await payRows(from, to, false), from, to);
}

export async function getOpenShift(): Promise<CashShift | undefined> {
  const [row] = await getDb().select().from(cashShifts).where(isNull(cashShifts.closedAt)).limit(1);
  return row;
}

/** Остання закрита зміна — з неї розмін і початок рахунку наступної */
export async function getLastClosedShift(): Promise<CashShift | undefined> {
  const [row] = await getDb()
    .select()
    .from(cashShifts)
    .where(isNotNull(cashShifts.closedAt))
    .orderBy(desc(cashShifts.closedAt))
    .limit(1);
  return row;
}

export async function getShiftHistory(limit = 30): Promise<CashShift[]> {
  return getDb()
    .select()
    .from(cashShifts)
    .where(isNotNull(cashShifts.closedAt))
    .orderBy(desc(cashShifts.closedAt))
    .limit(limit);
}

export type ShiftCash = {
  /** Від коли рахуємо: закриття попередньої зміни або відкриття першої */
  from: Date;
  opening: number;
  /** Готівка від клієнтів — передоплати й оплати, лише свої заявки */
  cashIn: number;
  /** Витрати готівкою, внесені за зміну (за createdAt) */
  cashSpent: number;
  /** Витрати без способу — не віднімаємо, показуємо окремо */
  unknownSpent: number;
  unknownCount: number;
  /** Очікувано в касі зараз, ще до «забрали з каси» */
  expected: number;
};

/**
 * Готівка відкритої зміни до моменту `at`. «Онлайн» не входить: з магазином
 * розраховуються окремо. Витрату відносимо до зміни за часом, коли її внесли.
 */
export async function getShiftCash(shift: CashShift, at: Date): Promise<ShiftCash> {
  const previous = await getLastClosedShift();
  const from = shiftStart(shift.openedAt, previous?.closedAt ?? null);

  const [rows, spent] = await Promise.all([
    payRows(from, at, true),
    getDb()
      .select({ amount: expenses.amount, method: expenses.method })
      .from(expenses)
      .where(within(expenses.createdAt, from, at)),
  ]);

  const cashIn = moneyByMethod(rows, from, at).cash;
  const byMethod = expensesByMethod(spent);
  const unknownCount = spent.filter((e) => e.method === null).length;

  return {
    from,
    opening: shift.openingCash,
    cashIn,
    cashSpent: byMethod.cash,
    unknownSpent: byMethod.none,
    unknownCount,
    expected: expectedCash({ opening: shift.openingCash, cashIn, cashSpent: byMethod.cash, collected: 0 }),
  };
}
