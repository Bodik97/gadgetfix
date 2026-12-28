import "server-only";
import { and, count, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { leadItems, leadPhotos, leads, leadSignatures, parts, type Lead } from "@/db/schema";
import { addEvent } from "@/db/events";
import { CHECKS } from "@/data/orderOptions";
import { notifyClientStatus, offerPrice } from "@/lib/clientBot";
import { closeOrder } from "@/lib/handover";
import { onlineWarranty, STAGE_ORDER, stageToStatus } from "@/lib/stage";
import { pushStatusToClient } from "@/lib/statusPush";
import { start } from "workflow/api";
import { remindPriceLater } from "@/workflows/remind-price";

/**
 * Переходи заявки на наступний етап. Окремо від файлів "use server": звідси
 * нічого не можна викликати з браузера напряму, лише через дії з перевіркою прав.
 */

/** Чого бракує, щоб піти далі з поточного кроку. null — усе на місці. */
async function missing(lead: Lead, form: FormData): Promise<string | null> {
  if (lead.channel === "online") return null;

  switch (lead.stage) {
    case "new": {
      const [[photos], [sign]] = await Promise.all([
        getDb().select({ n: count() }).from(leadPhotos).where(eq(leadPhotos.leadId, lead.id)),
        getDb()
          .select({ n: count() })
          .from(leadSignatures)
          .where(and(eq(leadSignatures.leadId, lead.id), eq(leadSignatures.kind, "intake"))),
      ]);
      if (photos.n === 0 && sign.n === 0) return "Додайте хоча б одне фото й підпис клієнта";
      if (photos.n === 0) return "Додайте хоча б одне фото телефона";
      if (sign.n === 0) return "Потрібен підпис клієнта при прийомі";
      return null;
    }
    case "diagnostics": {
      const [works] = await getDb()
        .select({ n: count() })
        .from(leadItems)
        .where(and(eq(leadItems.leadId, lead.id), eq(leadItems.kind, "work")));
      return works.n === 0 ? "Додайте хоча б одну роботу з ціною" : null;
    }
    case "ready": {
      const checked = form.getAll("check").map(String);
      if (!CHECKS.every((c) => checked.includes(c))) return "Перевірте все перед видачею";
      if (!lead.paymentMethod) return "Оберіть, як клієнт платить";
      const [sign] = await getDb()
        .select({ n: count() })
        .from(leadSignatures)
        .where(and(eq(leadSignatures.leadId, lead.id), eq(leadSignatures.kind, "handover")));
      return sign.n === 0 ? "Потрібен підпис клієнта при видачі" : null;
    }
    default:
      return null;
  }
}

/** Наступний етап. «Онлайн» іде коротким шляхом. */
export function nextStage(lead: Lead): Lead["stage"] | null {
  if (lead.channel === "online") {
    return lead.stage === "ready" ? "issued" : lead.stage === "in_progress" ? "ready" : lead.stage === "issued" ? null : "in_progress";
  }
  const i = STAGE_ORDER.indexOf(lead.stage);
  return i >= 0 && i < STAGE_ORDER.length - 1 ? STAGE_ORDER[i + 1] : null;
}

/**
 * Крок уперед — одна логіка для картки (головна кнопка) і дошки («Взяти собі»,
 * «Погодив», «Готово», «Віддати»): ті самі перевірки, списання деталей,
 * повідомлення клієнту. Повертає текст помилки або null.
 *
 * Права перевіряє той, хто викликає (server action); цей модуль сам по собі
 * з браузера недоступний. assign — призначити майстра, якщо ще нікого.
 */
export async function stepForward(me: { email: string }, lead: Lead, form: FormData, assign: boolean): Promise<string | null> {
  const id = lead.id;
  if (lead.flag === "refused") return "Клієнт відмовився — спершу «Повернути».";
  if (lead.flag === "paused") return "Заявка на паузі — спершу «Продовжити».";

  const to = nextStage(lead);
  if (!to) return null;

  const problem = await missing(lead, form);
  if (problem) return problem;

  // Видача своїм клієнтам — через закриття заявки: гарантія, кабінет, повідомлення
  if (to === "issued" && lead.channel === "own") {
    await getDb()
      .update(leads)
      .set({ paidAt: lead.paidAt ?? new Date(), updatedAt: new Date() })
      .where(eq(leads.id, id));
    await addEvent(id, {
      text: `Перевірено перед видачею: ${CHECKS.join(", ")}`,
      stage: "issued",
      actor: me.email,
    });
    await closeOrder({ ...lead, paidAt: lead.paidAt ?? new Date() });
    return null;
  }

  const status = stageToStatus(to, null, lead.ttn);
  const moved = await getDb()
    .update(leads)
    .set({
      stage: to,
      status,
      assignee: assign ? (lead.assignee ?? me.email) : lead.assignee,
      issuedAt: to === "issued" ? new Date() : lead.issuedAt,
      ...(to === "issued" ? onlineWarranty() : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(leads.id, id), eq(leads.stage, lead.stage)))
    .returning();
  if (moved.length === 0) return null;
  const after = moved[0];

  // Клієнт погодив — деталі зі складу списуємо (раз; повторно не списуються)
  if (to === "in_progress") await writeOffParts(id);

  if (status !== lead.status) {
    await addEvent(id, { status, stage: to, actor: me.email });
    if (lead.channel === "own") {
      await notifyClientStatus(after);
      await pushStatusToClient(lead, status);
    }
  } else {
    await addEvent(id, { stage: to, actor: me.email });
  }

  // «Надіслати ціну» — клієнт отримує її в Telegram з кнопкою «Погоджуюсь»,
  // а якщо мовчатиме добу — нагадування (Workflow спить і прокидається сам)
  if (to === "approval" && lead.channel === "own") {
    await offerPrice(after);
    try {
      await start(remindPriceLater, [id, after.price ?? 0]);
    } catch (e) {
      // Нагадування — зручність: без нього ціна однаково надіслана
      console.error("[advance] нагадування не заплановано:", e);
    }
  }

  return null;
}

/** Деталі зі складу в заявці — мінус одна на полиці, позначка «списано» */
async function writeOffParts(id: string) {
  const items = await getDb()
    .select()
    .from(leadItems)
    .where(and(eq(leadItems.leadId, id), isNull(leadItems.writtenOffAt)));
  for (const item of items) {
    if (!item.partId) continue;
    const done = await getDb()
      .update(leadItems)
      .set({ writtenOffAt: new Date() })
      .where(and(eq(leadItems.id, item.id), isNull(leadItems.writtenOffAt)))
      .returning({ id: leadItems.id });
    if (done.length > 0) {
      await getDb()
        .update(parts)
        .set({ qty: sql`greatest(0, ${parts.qty} - 1)` })
        .where(eq(parts.id, item.partId));
    }
  }
}
