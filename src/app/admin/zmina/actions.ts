"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { cashShifts } from "@/db/schema";
import { getLastClosedShift, getOpenShift, getShiftCash } from "@/db/kasa";
import { currentAdmin } from "@/lib/admin";
import { expectedCash, openingFrom } from "@/lib/kasa";
import { isUuid, plainText, readUah } from "@/lib/validate";

/**
 * Зміна каси. Каса одна, відкрита зміна — одна (це тримає і база).
 * Майстру очікувану суму й різницю не повертаємо: він рахує касу наосліп.
 */

async function who() {
  const me = await currentAdmin();
  if (!me) redirect("/admin/vhid");
  return me;
}

const field = (form: FormData, key: string) => String(form.get(key) ?? "");

function refresh() {
  revalidatePath("/admin/zmina");
  revalidatePath("/admin", "layout");
}

/** Друга відкрита зміна: база відмовляє з кодом 23505 (унікальний індекс) */
const isUniqueViolation = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
};

export async function openShift(_prev: string | null, form: FormData): Promise<string | null> {
  const me = await who();

  if (await getOpenShift()) return "Зміну вже відкрито — оновіть сторінку.";

  // Розмін — те, що лишилось у касі після попередньої зміни; перший вписує власник
  let opening = openingFrom((await getLastClosedShift()) ?? null);
  if (opening === null) {
    if (me.role !== "owner") return "Першу зміну відкриває власник: він вписує, скільки готівки в касі.";
    const typed = readUah(field(form, "opening"));
    if (typed === null || typed === undefined) {
      return "Впишіть розмін — скільки готівки в касі зараз, цілими гривнями (можна 0).";
    }
    opening = typed;
  }

  try {
    await getDb().insert(cashShifts).values({ master: me.email, openingCash: opening });
  } catch (e) {
    if (isUniqueViolation(e)) return "Зміну щойно відкрив хтось інший — оновіть сторінку.";
    throw e;
  }
  refresh();
  return null;
}

export async function closeShift(_prev: string | null, form: FormData): Promise<string | null> {
  const me = await who();
  const id = field(form, "id");
  if (!isUuid(id)) return "Зміну не знайдено — оновіть сторінку.";

  const [shift] = await getDb().select().from(cashShifts).where(eq(cashShifts.id, id)).limit(1);
  if (!shift || shift.closedAt) return "Цю зміну вже закрито — оновіть сторінку.";
  // Майстер закриває лише свою; забуту зміну майстра закриває власник
  if (me.role !== "owner" && shift.master !== me.email) return "Закрити можна лише свою зміну. Попросіть власника.";

  const counted = readUah(field(form, "counted"));
  if (counted === null || counted === undefined) {
    return "Впишіть, скільки готівки лишилось у касі — цілими гривнями, можна 0.";
  }
  const collected = readUah(field(form, "collected"));
  if (collected === undefined) return "«Забрали з каси» — цілими гривнями. Нічого не забирали — залиште порожнім.";

  const note = plainText(field(form, "note"), 500, true).trim() || null;
  const at = new Date();
  const cash = await getShiftCash(shift, at);
  const expected = expectedCash({ opening: cash.opening, cashIn: cash.cashIn, cashSpent: cash.cashSpent, collected: collected ?? 0 });

  // Умова closedAt is null: якщо двоє закривають одночасно, пройде лише один
  const done = await getDb()
    .update(cashShifts)
    .set({ closedAt: at, closedBy: me.email, collected: collected ?? 0, countedCash: counted, expectedCash: expected, note })
    .where(and(eq(cashShifts.id, id), isNull(cashShifts.closedAt)))
    .returning({ id: cashShifts.id });
  if (done.length === 0) return "Цю зміну вже закрито — оновіть сторінку.";

  refresh();
  return null;
}
