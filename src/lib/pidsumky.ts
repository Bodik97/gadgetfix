import type { Lead } from "@/db/schema";
import { plural } from "@/components/account/plural";
import { kyivDay, kyivDayStart } from "./month";

/**
 * Розрахунки для «Підсумків»: середній чек, частки, смужки. Чисті функції без
 * бази — сторінка лише підставляє в них числа з запитів, а тести перевіряють
 * крайні випадки (порожній період, ділення на нуль).
 */

/** Звідки прийшла заявка — канал на сайті, а не реклама, яка привела людину */
export const SOURCE_LABEL: Record<Lead["source"], string> = {
  landing: "Головна сторінка",
  model: "Сторінка моделі",
  services: "Сторінка послуг",
  "mail-in": "Ремонт поштою",
  manual: "Внесли вручну",
};

/** Середній чек у гривнях; null, коли оплачених робіт не було — ділити нема на що */
export function averageCheck(revenue: number, jobs: number): number | null {
  return jobs > 0 ? Math.round(revenue / jobs) : null;
}

/**
 * Підпис під середнім чеком. Виручка без жодної завершеної оплати можлива
 * лише з передоплат: getMoney рахує завдаток у день, коли його внесли, а
 * роботу — лише в день повної оплати.
 */
export function averageNote(revenue: number, jobs: number): string {
  if (jobs > 0) return `з ${jobs} ${plural(jobs, "оплаченої роботи", "оплачених робіт", "оплачених робіт")}`;
  return revenue > 0 ? "поки лише передоплати" : "оплачених робіт ще немає";
}

/** «з 1 заявки», «з 2 заявок», «з 21 заявки» */
export function ofLeads(n: number): string {
  return `з ${n} ${plural(n, "заявки", "заявок", "заявок")}`;
}

/** Частка у відсотках, округлена; null, коли ціле — нуль */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

export type Bar = { key: string; label: string; value: number; width: number };

/**
 * Рядки для горизонтальних смужок: від більшого до меншого, ширина — у
 * відсотках від найбільшого. Нулі прибираємо: смужка нульової довжини
 * нічого не каже. Ненульова смужка має хоч трохи видимої довжини.
 */
export function toBars(rows: { key: string; label: string; value: number }[]): Bar[] {
  const kept = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const max = kept[0]?.value ?? 0;
  return kept.map((r) => ({ ...r, width: Math.max(2, Math.round((r.value / max) * 100)) }));
}

/** Витрати, складені за статтями: одна сума на категорію */
export function sumByCategory<C extends string>(rows: { category: C; amount: number }[]): { category: C; total: number }[] {
  const totals = new Map<C, number>();
  for (const r of rows) totals.set(r.category, (totals.get(r.category) ?? 0) + r.amount);
  return [...totals].map(([category, total]) => ({ category, total }));
}

export type WorkloadRow = { key: string; name: string; inWork: number; issued: number; issuedSum: number };

/**
 * Рядки «Завантаження майстрів»: імʼя замість пошти, заявки без майстра —
 * окремим рядком унизу. Решта — від того, хто більше видав, далі — хто більше
 * тримає в роботі. Пошта, якої вже немає в команді, лишається поштою: так
 * видно, що заявки висять на колишньому акаунті.
 */
export function workloadRows(
  rows: { assignee: string | null; inWork: number; issued: number; issuedSum: number }[],
  names: Record<string, string>,
): WorkloadRow[] {
  const named = rows
    .filter((r) => r.assignee)
    .map((r) => ({ ...r, key: r.assignee!, name: names[r.assignee!] ?? r.assignee! }))
    .sort((a, b) => b.issued - a.issued || b.inWork - a.inWork || a.name.localeCompare(b.name, "uk"));
  const nobody = rows
    .filter((r) => !r.assignee)
    .map((r) => ({ ...r, key: "—", name: "Без майстра" }));

  return [...named, ...nobody].map(({ key, name, inWork, issued, issuedSum }) => ({ key, name, inWork, issued, issuedSum }));
}

/**
 * Останні 7 днів за київським календарем (сьогодні включно) і 7 днів перед
 * ними — для порівняння в «Огляді». Межі по днях, а не «мінус 168 годин»:
 * тоді тиждень не починався б посеред дня.
 */
export function weekRanges(now: Date): { current: { from: Date }; previous: { from: Date; to: Date } } {
  const [y, m, d] = kyivDay(now).split("-").map(Number);
  const from = kyivDayStart(y, m, d - 6);
  return { current: { from }, previous: { from: kyivDayStart(y, m, d - 13), to: from } };
}
