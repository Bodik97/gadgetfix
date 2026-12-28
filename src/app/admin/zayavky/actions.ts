"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { leads, partnerPrices, type PartnerPrice } from "@/db/schema";
import { addEvent, getLeadById } from "@/db/events";
import { currentAdmin } from "@/lib/admin";
import { offerPrice } from "@/lib/clientBot";
import { nextAction } from "@/lib/stage";
import { isUuid, LIMITS, plainText, readExternalNo } from "@/lib/validate";
import { parseBatch } from "@/lib/onlineBatch";
import { nextStage, stepForward } from "./[id]/move";

/**
 * Кнопка наступної дії на дошці: «Взяти собі», «Погодив», «Готово», «Віддати».
 *
 * Сервер сам вирішує, куди можна перейти (nextAction), — з форми беремо
 * лише id і бажаний етап. Не збігся (заявку вже рухнули з іншого телефона
 * або подвійний клік) — нічого не робимо. Сам перехід — та сама логіка, що й
 * у картці (stepForward): фото й підпис при прийомі, списання деталей зі складу.
 * Чогось бракує — повертаємо пояснення, кнопка покаже його й посилання на заявку.
 */
export async function moveStage(_prev: string | null, formData: FormData): Promise<string | null> {
  const me = await currentAdmin();
  if (!me) redirect("/admin/vhid");

  const id = String(formData.get("id") ?? "");
  const to = String(formData.get("to") ?? "");
  const lead = isUuid(id) ? await getLeadById(id) : undefined;
  if (!lead) return null;

  const action = nextAction(lead);
  if (action?.kind !== "move" || action.to !== to || nextStage(lead) !== to) return null;

  const problem = await stepForward(me, lead, formData, action.take === true);
  if (!problem) revalidatePath("/admin", "layout");
  return problem;
}

/** Зняти паузу — заявка повертається в роботу з того ж етапу */
export async function resumeLead(formData: FormData): Promise<void> {
  const me = await currentAdmin();
  if (!me) redirect("/admin/vhid");

  const id = String(formData.get("id") ?? "");
  if (!isUuid(id)) return;

  const done = await getDb()
    .update(leads)
    .set({ flag: null, pauseReason: null, updatedAt: new Date() })
    .where(and(eq(leads.id, id), eq(leads.flag, "paused")))
    .returning({ id: leads.id });
  if (done.length > 0) await addEvent(id, { text: "Зняли з паузи", actor: me.email });

  revalidatePath("/admin", "layout");
}

/**
 * Швидкий прийом від магазину «Онлайн»: № квитанції магазину, робота з його
 * прайсу (ціна й собівартість підставляються з прайсу) і примітка.
 * Без клієнта, фото й підпису — телефон приносить магазин.
 */
export async function createOnlineLead(_prev: string | null, formData: FormData): Promise<string | null> {
  const me = await currentAdmin();
  if (!me) redirect("/admin/vhid");

  const externalNo = readExternalNo(String(formData.get("externalNo") ?? ""));
  const priceId = String(formData.get("priceId") ?? "");
  const note = plainText(String(formData.get("note") ?? ""), LIMITS.problem, true).trim() || null;

  if (!externalNo) return "Впишіть № квитанції магазину — цифрами, наприклад М-4486.";

  const [item] = isUuid(priceId)
    ? await getDb().select().from(partnerPrices).where(eq(partnerPrices.id, priceId)).limit(1)
    : [];
  if (!item || !item.active) return "Виберіть роботу з прайсу магазину.";
  if (await externalTaken(externalNo)) return `${externalNo} уже прийнято — він є серед активних заявок.`;

  await insertOnlineLead(item, externalNo, note);

  revalidatePath("/admin", "layout");
  return null;
}

/** № квитанції магазину вже є серед активних заявок — другий раз той самий телефон не приймаємо */
async function externalTaken(externalNo: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.channel, "online"), eq(leads.externalNo, externalNo), ne(leads.stage, "issued")))
    .limit(1);
  return Boolean(row);
}

/** Заявка магазину: ціна й собівартість — з прайсу, номер О-… — з окремої послідовності */
async function insertOnlineLead(item: PartnerPrice, externalNo: string, note: string | null) {
  await getDb()
    .insert(leads)
    .values({
      name: "Магазин «Онлайн»",
      channel: "online",
      onlineNo: sql`nextval('online_no_seq')`,
      externalNo,
      model: item.model,
      service: item.work,
      problem: note,
      price: item.price,
      partsCost: item.cost,
      source: "manual",
    });
}

export type BatchResult = { created: number; failed: { line: string; reason: string }[] };

/**
 * Прийом пачкою: вставили список із повідомлення магазину — кожен впізнаний
 * рядок стає заявкою, невпізнані повертаються списком, щоб додати їх вручну.
 */
export async function createOnlineBatch(_prev: BatchResult | null, formData: FormData): Promise<BatchResult> {
  const me = await currentAdmin();
  if (!me) redirect("/admin/vhid");

  const text = String(formData.get("text") ?? "").slice(0, 10_000);
  const prices = await getDb().select().from(partnerPrices).where(eq(partnerPrices.active, true));
  const lines = parseBatch(text, prices);

  let created = 0;
  const failed: BatchResult["failed"] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    if (!l.ok) {
      failed.push({ line: l.line, reason: l.reason });
      continue;
    }
    if (seen.has(l.externalNo) || (await externalTaken(l.externalNo))) {
      failed.push({ line: l.line, reason: "цей № уже прийнято" });
      continue;
    }
    seen.add(l.externalNo);
    const item = prices.find((p) => p.id === l.priceId)!;
    await insertOnlineLead(item, l.externalNo, l.note && plainText(l.note, LIMITS.problem).trim());
    created++;
  }

  if (created > 0) revalidatePath("/admin", "layout");
  return { created, failed };
}

/**
 * «Нагадати» з «Огляду»: клієнт мовчить про ціну — надсилаємо її в Telegram
 * ще раз, з тими самими кнопками «Погоджуюсь / Передзвоніть мені».
 */
export async function remindPrice(formData: FormData): Promise<void> {
  const me = await currentAdmin();
  if (!me) redirect("/admin/vhid");

  const id = String(formData.get("id") ?? "");
  const lead = isUuid(id) ? await getLeadById(id) : undefined;
  if (!lead || lead.channel !== "own" || lead.stage !== "approval" || lead.flag) return;

  const sent = await offerPrice(lead);
  await addEvent(id, {
    text: sent ? "Нагадали клієнту про ціну в Telegram" : "Клієнт без Telegram — нагадати треба дзвінком",
    actor: me.email,
  });
  revalidatePath("/admin", "layout");
}
