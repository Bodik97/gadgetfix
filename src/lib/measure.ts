/**
 * Заміри батареї й зарядки та походження деталей: розбір того, що вписав
 * майстер, і підписи для екрана. Чисті функції — без бази, їх легко тестувати.
 */

export const ORIGIN_LABEL = {
  original: "Оригінал",
  oem: "OEM / сервісна",
  copy: "Копія",
  used: "Б/в донор",
} as const;

export type Origin = keyof typeof ORIGIN_LABEL;

export const isOrigin = (v: unknown): v is Origin => typeof v === "string" && v in ORIGIN_LABEL;

/** Що міряємо: які поля показуємо для кожного виду */
export const MEASURE_FIELDS = {
  battery: [
    { key: "capacityPct", label: "Ємність, %", int: true, max: 100 },
    { key: "cycles", label: "Цикли", int: true, max: 20000 },
    { key: "voltage", label: "Напруга, В", int: false, max: 50 },
  ],
  charging: [
    { key: "voltage", label: "Напруга, В", int: false, max: 50 },
    { key: "amps", label: "Струм, А", int: false, max: 20 },
    { key: "watts", label: "Потужність, Вт", int: false, max: 300 },
  ],
} as const;

export type MeasureKind = keyof typeof MEASURE_FIELDS;

/**
 * Число із поля: кома чи крапка, пробіли ігноруємо. null — поле порожнє,
 * undefined — вписано не число або поза межами 0…max.
 */
export function readNumber(raw: string, max: number, int: boolean): number | null | undefined {
  const v = raw.replace(/\s/g, "").replace(",", ".");
  if (v === "") return null;
  if (!/^\d+(\.\d+)?$/.test(v)) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n > max) return undefined;
  if (int) return Number.isInteger(n) ? n : undefined;
  return Math.round(n * 100) / 100;
}

/** Різниця «після − до»; null, якщо бракує одного з чисел */
export function delta(before: number | null | undefined, after: number | null | undefined): number | null {
  if (before == null || after == null) return null;
  return Math.round((after - before) * 100) / 100;
}

/** Чи ця зміна — на краще: для циклів менше не буває «краще», тому там нейтрально */
export function isBetter(field: string, d: number): boolean | null {
  if (d === 0 || field === "cycles") return null;
  return d > 0;
}
