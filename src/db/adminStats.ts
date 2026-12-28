import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { ARCHIVED } from "@/data/leadStatus";
import { active } from "./board";
import { getDb } from "./index";
export { monthStart } from "@/lib/month";
import { leadEvents, leads, type Lead, type LeadEvent } from "./schema";

/** Лічильники в шапці адмінки — рахуються по всій базі, не по сторінці */
export type Counters = {
  total: number;
  fresh: number;
  toShip: number;
};

export async function getCounters(): Promise<Counters> {
  // Лічильники — про своїх клієнтів; магазин «Онлайн» видно на фільтрі в «Заявках»
  const own = eq(leads.channel, "own");
  const [[{ total }], [{ fresh }], [{ toShip }]] = await Promise.all([
    getDb().select({ total: count() }).from(leads).where(own),
    getDb().select({ fresh: count() }).from(leads).where(and(own, eq(leads.status, "new"))),
    getDb()
      .select({ toShip: count() })
      .from(leads)
      // Закрита заявка відправки вже не чекає: пристрій видали в руки або від ремонту відмовились
      .where(and(own, eq(leads.deliveryRequested, true), isNull(leads.ttn), notInArray(leads.status, ARCHIVED))),
  ]);

  return { total, fresh, toShip };
}

export type Money = {
  revenue: number;
  cost: number;
  profit: number;
  jobs: number;
};


const within = (column: PgColumn, from: Date, to?: Date) =>
  to ? and(gte(column, from), lt(column, to)) : gte(column, from);

/**
 * Гроші за проміжок. Рахуємо за датою, коли гроші зайшли, а не за датою
 * заявки: ремонт, прийнятий у серпні й оплачений у вересні, належить вересню.
 *
 * Так само, як журнал каси: завдаток — у день, коли його внесли, решта — у
 * день повної оплати. Інакше плитка й журнал розходились би на роботі, де
 * завдаток дали в одному місяці, а доплатили в наступному. Деталь і сама
 * робота рахуються в день повної оплати.
 */
export async function getMoney(from: Date, to?: Date): Promise<Money> {
  const paid = within(leads.paidAt, from, to);
  const prepaid = within(leads.prepaidAt, from, to);

  const [row] = await getDb()
    .select({
      revenue: sql<number>`(
        coalesce(sum(case when ${paid} then coalesce(${leads.price}, 0)
          - case when ${leads.prepaidAt} is not null then coalesce(${leads.prepayment}, 0) else 0 end end), 0)
        + coalesce(sum(case when ${prepaid} then ${leads.prepayment} end), 0)
      )::int`,
      cost: sql<number>`coalesce(sum(case when ${paid} then ${leads.partsCost} end), 0)::int`,
      jobs: sql<number>`(count(*) filter (where ${paid}))::int`,
    })
    .from(leads)
    .where(or(paid, prepaid));

  return { ...row, profit: row.revenue - row.cost };
}

/** Хроніка для набору заявок — одним запитом, а не по одному на кожну */
export async function getEventsFor(ids: string[]): Promise<Map<string, LeadEvent[]>> {
  const byLead = new Map<string, LeadEvent[]>();
  if (ids.length === 0) return byLead;

  const rows = await getDb()
    .select()
    .from(leadEvents)
    .where(inArray(leadEvents.leadId, ids))
    .orderBy(asc(leadEvents.createdAt));

  for (const e of rows) {
    const list = byLead.get(e.leadId) ?? [];
    list.push(e);
    byLead.set(e.leadId, list);
  }

  return byLead;
}

/** Скільки грошей ще не зайшло: ціна виставлена, робота не відмовлена, оплати немає */
export type Outstanding = { jobs: number; billed: number; prepaid: number; due: number };

export async function getOutstanding(): Promise<Outstanding> {
  const [row] = await getDb()
    .select({
      jobs: count(),
      billed: sql<number>`coalesce(sum(${leads.price}), 0)::int`,
      // Лише ті завдатки, що справді надійшли: вписана сума без відмітки — ще не гроші
      prepaid: sql<number>`coalesce(sum(case when ${leads.prepaidAt} is not null then ${leads.prepayment} end), 0)::int`,
    })
    .from(leads)
    .where(
      and(isNotNull(leads.price), isNull(leads.paidAt), ne(leads.status, "rejected")),
    );

  // Передоплату клієнт уже вніс, тож до отримання лишається різниця
  return { ...row, due: row.billed - row.prepaid };
}

/** Оплачені роботи за проміжок — рядками, для таблиці та вивантаження */
export async function getPaidLeads(from: Date, to?: Date) {
  const where = to
    ? and(gte(leads.paidAt, from), lt(leads.paidAt, to))
    : gte(leads.paidAt, from);

  return getDb()
    .select({
      orderNo: leads.orderNo,
      paidAt: leads.paidAt,
      name: leads.name,
      phone: leads.phone,
      model: leads.model,
      service: leads.service,
      price: leads.price,
      partsCost: leads.partsCost,
      prepayment: leads.prepayment,
    })
    .from(leads)
    .where(where)
    .orderBy(desc(leads.paidAt));
}

/**
 * Скільки своїх заявок прийшло за проміжок, за каналом на сайті. Магазин
 * «Онлайн» не рахуємо: його заявки приходять не з сайту.
 */
export async function getLeadsBySource(from: Date, to?: Date): Promise<{ source: Lead["source"]; leads: number }[]> {
  return getDb()
    .select({ source: leads.source, leads: count() })
    .from(leads)
    .where(and(eq(leads.channel, "own"), within(leads.createdAt, from, to)))
    .groupBy(leads.source);
}

/**
 * Свої заявки за проміжок (за датою створення) і скільки з них закрили без
 * ремонту: відмова в старому статусі або позначка «відмова» на новій дошці.
 * Дати відмови в базі немає, тому обидва числа — про заявки, створені в цей проміжок.
 */
export async function getRefusals(from: Date, to?: Date): Promise<{ created: number; refused: number }> {
  const [row] = await getDb()
    .select({
      created: count(),
      refused: sql<number>`(count(*) filter (where ${leads.status} = 'rejected' or ${leads.flag} = 'refused'))::int`,
    })
    .from(leads)
    .where(and(eq(leads.channel, "own"), within(leads.createdAt, from, to)));

  return row;
}

export type Workload = { assignee: string | null; inWork: number; issued: number; issuedSum: number };

/**
 * Хто скільки тягне: що зараз на руках (усі невидані заявки без відмови — від
 * нової до готової, і на паузі теж, як у «Хто чим зайнятий» в «Огляді») і що
 * видано за проміжок, із сумою цін виданого. Обидва канали — заявки «Онлайн»
 * теж робота майстра.
 *
 * «Видано» — як у розрахунку з «Онлайн»: заявка й зараз на етапі «видано» і
 * без відмови. Однієї дати видачі мало: вона лишається, коли заявку повернули
 * на попередній етап, і ставиться відмові, яку віддали без ремонту.
 */
export async function getWorkload(from: Date, to?: Date): Promise<Workload[]> {
  const issued = and(eq(leads.stage, "issued"), or(isNull(leads.flag), ne(leads.flag, "refused")), within(leads.issuedAt, from, to));

  return getDb()
    .select({
      assignee: leads.assignee,
      inWork: sql<number>`(count(*) filter (where ${active}))::int`,
      issued: sql<number>`(count(*) filter (where ${issued}))::int`,
      issuedSum: sql<number>`coalesce(sum(${leads.price}) filter (where ${issued}), 0)::int`,
    })
    .from(leads)
    .where(or(active, issued))
    .groupBy(leads.assignee);
}
