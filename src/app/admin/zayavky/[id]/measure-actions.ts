"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { leadItems, leadMeasurements, leadPromises } from "@/db/schema";
import { adminDirectory, currentAdmin } from "@/lib/admin";
import { isOrigin, MEASURE_FIELDS, readNumber, type MeasureKind } from "@/lib/measure";
import { isUuid, LIMITS, plainText } from "@/lib/validate";

/**
 * Дії для даних, які майстер фіксує «для себе»: заміри батареї й зарядки,
 * походження деталей, хто виконав, що пообіцяли клієнтові. Клієнт цього не бачить.
 */

async function master() {
  const me = await currentAdmin();
  if (!me) redirect("/admin/vhid");
  return me;
}

const field = (form: FormData, key: string) => String(form.get(key) ?? "");
const idOf = (form: FormData, key = "id") => {
  const v = field(form, key);
  return isUuid(v) ? v : "";
};
const refresh = (id: string) => revalidatePath(`/admin/zayavky/${id}`);

/** Заміри одного виду й фази («до»/«після»): записуємо весь набір полів разом */
export async function saveMeasurement(form: FormData): Promise<string | null> {
  const me = await master();
  const id = idOf(form);
  const kind = field(form, "kind");
  const phase = field(form, "phase");
  if (!id || (kind !== "battery" && kind !== "charging") || (phase !== "before" && phase !== "after")) return null;

  const values: Record<string, number | null> = {};
  for (const f of MEASURE_FIELDS[kind as MeasureKind]) {
    const n = readNumber(field(form, f.key), f.max, f.int);
    if (n === undefined) return `${f.label}: впишіть число від 0 до ${f.max}.`;
    values[f.key] = n;
  }
  const serial = plainText(field(form, "serial"), LIMITS.short).trim() || null;
  const tool = plainText(field(form, "tool"), LIMITS.short).trim() || null;
  const note = plainText(field(form, "note"), LIMITS.problem, true).trim() || null;

  const row = {
    serial: kind === "battery" ? serial : null,
    tool: kind === "charging" ? tool : null,
    note,
    cycles: values.cycles ?? null,
    capacityPct: values.capacityPct ?? null,
    voltage: values.voltage ?? null,
    amps: values.amps ?? null,
    watts: values.watts ?? null,
    actor: me.email,
    updatedAt: new Date(),
  };
  await getDb()
    .insert(leadMeasurements)
    .values({ leadId: id, kind, phase, ...row })
    .onConflictDoUpdate({ target: [leadMeasurements.leadId, leadMeasurements.kind, leadMeasurements.phase], set: row });
  refresh(id);
  return null;
}

/** Походження, постачальник і виконавець рядка заявки (деталі й роботи) */
export async function saveItemMeta(form: FormData): Promise<void> {
  await master();
  const id = idOf(form);
  const itemId = idOf(form, "itemId");
  if (!id || !itemId) return;

  const origin = field(form, "origin");
  const doneBy = field(form, "doneBy");
  const known = adminDirectory().some((a) => a.email === doneBy);
  await getDb()
    .update(leadItems)
    .set({
      origin: isOrigin(origin) ? origin : null,
      supplier: plainText(field(form, "supplier"), LIMITS.short).trim() || null,
      doneBy: known ? doneBy : null,
    })
    .where(and(eq(leadItems.id, itemId), eq(leadItems.leadId, id)));
  refresh(id);
}

export async function addPromise(form: FormData): Promise<string | null> {
  const me = await master();
  const id = idOf(form);
  if (!id) return null;
  const text = plainText(field(form, "text"), LIMITS.problem, true).trim();
  if (!text) return "Напишіть, що сказали клієнту.";
  await getDb().insert(leadPromises).values({ leadId: id, text, actor: me.email });
  refresh(id);
  return null;
}

export async function removePromise(form: FormData): Promise<void> {
  await master();
  const id = idOf(form);
  const promiseId = idOf(form, "promiseId");
  if (!id || !promiseId) return;
  await getDb().delete(leadPromises).where(and(eq(leadPromises.id, promiseId), eq(leadPromises.leadId, id)));
  refresh(id);
}
