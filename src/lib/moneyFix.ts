import { PAYMENT_LABEL } from "@/data/orderOptions";
import type { Method } from "./kasa";

/** Гроші заявки, які власник може виправити після оплати */
export type MoneyState = {
  price: number | null;
  partsCost: number | null;
  prepayment: number | null;
  prepaymentMethod: Method | null;
  paymentMethod: Method | null;
  paid: boolean;
};

const uah = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("uk-UA")} ₴`);
const method = (m: Method | null) => (m ? PAYMENT_LABEL[m].toLowerCase() : "не вказано");

const FIELDS: { key: keyof MoneyState; label: string; show: (v: never) => string }[] = [
  { key: "price", label: "Ціна", show: uah },
  { key: "partsCost", label: "Деталі (собівартість)", show: uah },
  { key: "prepayment", label: "Передоплата", show: uah },
  { key: "prepaymentMethod", label: "Чим внесли передоплату", show: method },
  { key: "paymentMethod", label: "Чим оплатили решту", show: method },
  { key: "paid", label: "Оплачено", show: (v: boolean) => (v ? "так" : "ні") },
];

/** «Ціна: 1 500 ₴ → 1 700 ₴» — лише те, що змінилось. Порожньо — змін немає */
export function moneyChanges(before: MoneyState, after: MoneyState): string[] {
  return FIELDS.filter((f) => before[f.key] !== after[f.key]).map(
    (f) => `${f.label}: ${f.show(before[f.key] as never)} → ${f.show(after[f.key] as never)}`,
  );
}

/**
 * Чи з'являються гроші, яких раніше не було: «оплачено» ні → так або нова
 * передоплата. Сервер ставить їм сьогоднішню дату (стару не переписує),
 * тож вони потрапляють у сьогоднішню Касу й поточну зміну.
 */
export function recordsToday(before: MoneyState, after: MoneyState): boolean {
  return (!before.paid && after.paid) || (before.prepayment === null && after.prepayment !== null);
}
