import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { fake } from "./helpers/fakeDb";
import { leadItems, leadPhotos, leads, leadSignatures, partnerPrices } from "@/db/schema";

/**
 * Кнопки на дошці «Заявки». Переходи вирішує сервер: з форми приходять лише
 * id і бажаний етап, і чужий перехід (стара вкладка, підроблена форма)
 * нічого не змінює. Клієнту пишемо лише тоді, коли змінився його статус.
 */

const m = vi.hoisted(() => ({
  admin: true as boolean,
  told: [] as string[],
  pushed: [] as string[],
}));

vi.mock("@/db", () => ({ getDb: () => fake.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/admin", () => ({
  currentAdmin: async () => (m.admin ? { name: "Богдан", email: "b@x.ua", role: "owner" } : null),
}));
vi.mock("@/lib/clientBot", () => ({
  notifyClientStatus: async (lead: { status: string }) => {
    m.told.push(lead.status);
    return true;
  },
}));
vi.mock("@/lib/statusPush", () => ({
  pushStatusToClient: async (_lead: unknown, next: string) => {
    m.pushed.push(next);
  },
}));

import { createOnlineLead, moveStage } from "@/app/admin/zayavky/actions";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

const BASE = {
  id: "11111111-1111-1111-1111-111111111111",
  orderNo: 1092,
  name: "Олена",
  channel: "own",
  stage: "approval",
  status: "new",
  flag: null,
  ttn: null,
  assignee: null,
  issuedAt: null,
  problems: [],
  condition: [],
  kit: [],
  source: "manual",
  createdAt: new Date("2026-11-10T10:00:00Z"),
  updatedAt: new Date("2026-11-10T10:00:00Z"),
};

/** Повний рядок заявки, як його віддає update … returning() справжньої бази */
const fullRow = (over: Record<string, unknown> = {}) => {
  const row: Record<string, unknown> = { ...BASE, ...over };
  return Object.fromEntries(
    Object.entries(getTableColumns(leads)).map(([key, col]) => [
      key,
      key in row ? row[key] : col.columnType === "PgArray" ? [] : null,
    ]),
  );
};

const updates = () => fake.writes().filter((q) => q.sql.startsWith('update "leads"'));
const events = () => fake.writes().filter((q) => q.sql.startsWith('insert into "lead_events"'));

beforeEach(() => {
  fake.reset();
  m.admin = true;
  m.told = [];
  m.pushed = [];
  // update … returning() віддає весь рядок заявки — як справжня база
  fake.onUpdate(leads, () => [fullRow()]);
});

describe("moveStage", () => {
  it("без входу — на сторінку входу, база не чіпається", async () => {
    m.admin = false;
    await expect(moveStage(null, form({ id: BASE.id, to: "in_progress" }))).rejects.toThrow("REDIRECT:/admin/vhid");
    expect(fake.writes()).toEqual([]);
  });

  it("«Погодив»: у роботу, клієнт дізнається (статус змінився)", async () => {
    fake.reset(); // свій рядок після update замість загального з beforeEach
    fake.onSelect(leads, () => [BASE]);
    fake.onUpdate(leads, () => [fullRow({ stage: "in_progress", status: "in_progress" })]);
    await moveStage(null, form({ id: BASE.id, to: "in_progress" }));
    expect(updates()).toHaveLength(1);
    expect(updates()[0].params).toEqual(expect.arrayContaining(["in_progress"]));
    expect(m.told).toEqual(["in_progress"]);
    expect(m.pushed).toEqual(["in_progress"]);
    expect(events()).toHaveLength(1);
  });

  it("перехід, якого немає в наступній дії, нічого не робить", async () => {
    fake.onSelect(leads, () => [BASE]);
    // З «Погодження» стрибнути одразу у «Видано» не можна
    await moveStage(null, form({ id: BASE.id, to: "issued" }));
    expect(fake.writes()).toEqual([]);
    expect(m.told).toEqual([]);
  });

  it("«Взяти собі» з нової: діагностика, майстер призначений, клієнту нічого (статус той самий)", async () => {
    fake.onSelect(leads, () => [{ ...BASE, stage: "new" }]);
    fake.onSelect(leadPhotos, () => [{ n: 2 }]);
    fake.onSelect(leadSignatures, () => [{ n: 1 }]);
    expect(await moveStage(null, form({ id: BASE.id, to: "diagnostics" }))).toBeNull();
    expect(updates()[0].params).toEqual(expect.arrayContaining(["diagnostics", "b@x.ua"]));
    expect(m.told).toEqual([]);
    // Подія лише для адмінки: з етапом, без статусу
    expect(events()).toHaveLength(1);
  });

  it("«Онлайн» → «Віддати»: заявка видана, клієнту магазину не пишемо", async () => {
    fake.onSelect(leads, () => [{ ...BASE, channel: "online", stage: "ready", status: "ready", onlineNo: 5 }]);
    await moveStage(null, form({ id: BASE.id, to: "issued" }));
    expect(updates()[0].params).toEqual(expect.arrayContaining(["issued", "done", 30]));
    // Гарантія магазину — місяць від сьогодні
    const until = updates()[0].params.find((v) => typeof v === "string" && /^\d{4}-/.test(v) && v > new Date(Date.now() + 29 * 864e5).toISOString());
    expect(until).toBeDefined();
    expect(m.told).toEqual([]);
    expect(m.pushed).toEqual([]);
  });

  it("заявку вже рухнули з іншого телефона — подію не пишемо", async () => {
    fake.reset();
    fake.onUpdate(leads, () => []);
    fake.onSelect(leads, () => [BASE]);
    await moveStage(null, form({ id: BASE.id, to: "in_progress" }));
    expect(events()).toEqual([]);
    expect(m.told).toEqual([]);
  });
});

describe("дошка = картка: ті самі перевірки й списання", () => {
  const PART = "33333333-3333-3333-3333-333333333333";
  const ITEM = "44444444-4444-4444-4444-444444444444";
  const partUpdates = () => fake.writes().filter((q) => q.sql.startsWith('update "parts"'));

  it("«Взяти собі» без фото й підпису — пояснення, заявка не рухається", async () => {
    fake.onSelect(leads, () => [{ ...BASE, stage: "new" }]);
    fake.onSelect(leadPhotos, () => [{ n: 0 }]);
    fake.onSelect(leadSignatures, () => [{ n: 0 }]);
    expect(await moveStage(null, form({ id: BASE.id, to: "diagnostics" }))).toBe("Додайте хоча б одне фото й підпис клієнта");
    expect(fake.writes()).toEqual([]);
  });

  it("«Взяти собі»: є фото, нема підпису — так і кажемо", async () => {
    fake.onSelect(leads, () => [{ ...BASE, stage: "new" }]);
    fake.onSelect(leadPhotos, () => [{ n: 1 }]);
    fake.onSelect(leadSignatures, () => [{ n: 0 }]);
    expect(await moveStage(null, form({ id: BASE.id, to: "diagnostics" }))).toMatch(/підпис клієнта при прийомі/);
    expect(fake.writes()).toEqual([]);
  });

  it("«Онлайн» «Взяти»: фото й підпис не потрібні, як і в картці", async () => {
    fake.onSelect(leads, () => [{ ...BASE, channel: "online", stage: "new", onlineNo: 7 }]);
    expect(await moveStage(null, form({ id: BASE.id, to: "in_progress" }))).toBeNull();
    expect(updates()[0].params).toEqual(expect.arrayContaining(["in_progress"]));
  });

  it("«Погодив» списує деталь зі складу — рівно одну", async () => {
    fake.reset(); // свій рядок після update замість загального з beforeEach
    fake.onSelect(leads, () => [BASE]);
    fake.onUpdate(leads, () => [fullRow({ stage: "in_progress", status: "in_progress" })]);
    fake.onSelect(leadItems, () => [{ id: ITEM, leadId: BASE.id, partId: PART, writtenOffAt: null }]);
    fake.onUpdate(leadItems, () => [{ id: ITEM }]);
    expect(await moveStage(null, form({ id: BASE.id, to: "in_progress" }))).toBeNull();
    expect(partUpdates()).toHaveLength(1);
    expect(partUpdates()[0].sql).toMatch(/greatest\(0, "parts"\."qty" - 1\)/);
    expect(partUpdates()[0].params).toEqual(expect.arrayContaining([PART]));
  });

  it("повторне «Погодив» (заявка вже в роботі) — склад не чіпаємо вдруге", async () => {
    fake.onSelect(leads, () => [{ ...BASE, stage: "in_progress", status: "in_progress" }]);
    fake.onSelect(leadItems, () => [{ id: ITEM, leadId: BASE.id, partId: PART, writtenOffAt: null }]);
    expect(await moveStage(null, form({ id: BASE.id, to: "in_progress" }))).toBeNull();
    expect(fake.writes()).toEqual([]);
  });

  it("два натискання одночасно: рядок уже списаний іншим — полицю не зменшуємо", async () => {
    fake.reset(); // свій рядок після update замість загального з beforeEach
    fake.onSelect(leads, () => [BASE]);
    fake.onUpdate(leads, () => [fullRow({ stage: "in_progress", status: "in_progress" })]);
    fake.onSelect(leadItems, () => [{ id: ITEM, leadId: BASE.id, partId: PART, writtenOffAt: null }]);
    // Умова written_off_at is null не спрацювала — рядок списав інший запит
    fake.onUpdate(leadItems, () => []);
    await moveStage(null, form({ id: BASE.id, to: "in_progress" }));
    expect(partUpdates()).toEqual([]);
  });
});

describe("createOnlineLead", () => {
  const PRICE = {
    id: "22222222-2222-2222-2222-222222222222",
    model: "Redmi 13C",
    work: "АКБ",
    price: 400,
    cost: 250,
    active: true,
    createdAt: new Date(),
  };

  it("без № магазину — підказка, нічого не створено", async () => {
    expect(await createOnlineLead(null, form({ externalNo: " ", priceId: PRICE.id }))).toMatch(/№/);
    expect(fake.writes()).toEqual([]);
  });

  it("робота не з прайсу — відмова", async () => {
    fake.onSelect(partnerPrices, () => []);
    expect(await createOnlineLead(null, form({ externalNo: "М-1", priceId: PRICE.id }))).toMatch(/прайсу/);
    expect(fake.writes()).toEqual([]);
  });

  it("той самий № магазину вже в роботі — вдруге не приймаємо", async () => {
    fake.onSelect(partnerPrices, () => [PRICE]);
    fake.onSelect(leads, () => [{ id: "x" }]);
    expect(await createOnlineLead(null, form({ externalNo: "М-4486", priceId: PRICE.id }))).toMatch(/уже прийнято/);
    expect(fake.writes()).toEqual([]);
  });

  it("ціна й собівартість — з прайсу магазину, а не з форми", async () => {
    fake.onSelect(partnerPrices, () => [PRICE]);
    const res = await createOnlineLead(
      null,
      form({ externalNo: "М-4486", priceId: PRICE.id, price: "1", note: "тріснуте скло" }),
    );
    expect(res).toBeNull();
    const insert = fake.writes().find((q) => q.sql.startsWith('insert into "leads"'))!;
    expect(insert.sql).toContain("nextval('online_no_seq')");
    expect(insert.params).toEqual(expect.arrayContaining(["online", "М-4486", "Redmi 13C", "АКБ", 400, 250]));
  });
});
