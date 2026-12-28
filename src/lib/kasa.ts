/**
 * Каса: розрахунки без бази. Ті самі правила, що й getMoney: передоплата —
 * у день, коли її внесли, решта (ціна мінус внесена передоплата) — у день
 * повної оплати. Звідси збіг «за способами + не вказано = Оплачено».
 */

export type Method = "cash" | "card" | "transfer";
/** «none» — спосіб не вказано (старі записи) */
export type MethodKey = Method | "none";

export const METHOD_KEYS: readonly MethodKey[] = ["cash", "card", "transfer", "none"];

export const isMethod = (v: unknown): v is Method => v === "cash" || v === "card" || v === "transfer";

/** Гроші однієї заявки — те, що потрібно для каси */
export type PayRow = {
  price: number | null;
  prepayment: number | null;
  prepaidAt: Date | null;
  paidAt: Date | null;
  paymentMethod: Method | null;
  prepaymentMethod: Method | null;
};

export type ByMethod = Record<MethodKey, number>;

const empty = (): ByMethod => ({ cash: 0, card: 0, transfer: 0, none: 0 });

/** [from, to): від включно, до — ні; без `to` — до сьогодні */
const inRange = (d: Date | null, from: Date, to?: Date) =>
  d !== null && d >= from && (to === undefined || d < to);

/** Скільки грошей зайшло кожним способом за проміжок */
export function moneyByMethod(rows: PayRow[], from: Date, to?: Date): ByMethod {
  const sum = empty();
  for (const r of rows) {
    if (inRange(r.prepaidAt, from, to) && r.prepayment !== null) {
      sum[r.prepaymentMethod ?? "none"] += r.prepayment;
    }
    if (inRange(r.paidAt, from, to)) {
      const rest = (r.price ?? 0) - (r.prepaidAt !== null ? (r.prepayment ?? 0) : 0);
      sum[r.paymentMethod ?? "none"] += rest;
    }
  }
  return sum;
}

export const totalOf = (m: ByMethod) => m.cash + m.card + m.transfer + m.none;

/** Витрати за способом — для зміни: готівкові віднімаємо, без способу показуємо окремо */
export function expensesByMethod(rows: { amount: number; method: Method | null }[]): ByMethod {
  const sum = empty();
  for (const e of rows) sum[e.method ?? "none"] += e.amount;
  return sum;
}

/** Очікувана готівка = розмін + готівка від клієнтів − готівкові витрати − забрали з каси */
export function expectedCash(p: { opening: number; cashIn: number; cashSpent: number; collected: number }): number {
  return p.opening + p.cashIn - p.cashSpent - p.collected;
}

/**
 * Звідки рахувати готівку зміни: від закриття попередньої — так гроші, що
 * зайшли між змінами (зміну забули відкрити), не губляться. Перша зміна — від
 * свого відкриття.
 */
export function shiftStart(openedAt: Date, previousClosedAt: Date | null): Date {
  return previousClosedAt ?? openedAt;
}

/**
 * Розмін нової зміни: що лишилось у касі після попередньої. null — змін ще не
 * було, перший розмін вписує власник.
 */
export function openingFrom(previous: { countedCash: number | null } | null): number | null {
  return previous?.countedCash ?? null;
}
