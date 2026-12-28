import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { fake } from "./helpers/fakeDb";
import { leadItems, leadPhotos, leads, leadSignatures } from "@/db/schema";

/**
 * Сторінка заявки: головна кнопка не пускає далі без обовʼязкового (ТЗ 3.3),
 * а гроші не можна змінити мовчки після оплати.
 */

const m = vi.hoisted(() => ({
  admin: true as boolean,
  role: "owner" as "owner" | "master",
  told: [] as string[],
  offered: 0,
  closed: 0,
  scheduled: [] as unknown[][],
}));

vi.mock("@/db", () => ({ getDb: () => fake.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/admin", () => ({
  currentAdmin: async () => (m.admin ? { name: "Богдан", email: "b@x.ua", role: m.role } : null),
}));
vi.mock("@/lib/clientBot", () => ({
  notifyClientStatus: async (lead: { status: string }) => {
    m.told.push(lead.status);
    return true;
  },
  offerPrice: async () => {
    m.offered++;
    return true;
  },
}));
vi.mock("@/lib/statusPush", () => ({ pushStatusToClient: async () => {} }));
vi.mock("@/lib/handover", () => ({
  closeOrder: async (lead: unknown) => {
    m.closed++;
    return lead;
  },
}));
vi.mock("@/lib/photoPair", () => ({ savePhoto: async () => "leads/x/1" }));
vi.mock("@/db/discounts", () => ({ releaseDiscount: async () => {} }));
vi.mock("workflow/api", () => ({
  start: async (_wf: unknown, args: unknown[]) => {
    m.scheduled.push(args);
  },
}));
vi.mock("@/workflows/remind-price", () => ({ remindPriceLater: () => {} }));

import { addItem, advance, fixMoney, pause, refuse, saveList, savePayment, savePrepayment, saveText, uploadPhoto } from "@/app/admin/zayavky/[id]/actions";

const ID = "11111111-1111-1111-1111-111111111111";
const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
};

const LEAD = {
  id: ID,
  orderNo: 1092,
  name: "Олена",
  channel: "own",
  stage: "new",
  status: "new",
  flag: null,
  ttn: null,
  assignee: null,
  paidAt: null,
  paymentMethod: null,
  issuedAt: null,
  problems: [],
  condition: [],
  kit: [],
  source: "manual",
  createdAt: new Date("2026-11-10T10:00:00Z"),
  updatedAt: new Date("2026-11-10T10:00:00Z"),
};

/** Рядок заявки з усіма колонками в порядку таблиці — для update … returning() */
const fullRow = (over: Record<string, unknown> = {}) => {
  const row: Record<string, unknown> = { ...LEAD, ...over };
  return Object.fromEntries(
    Object.entries(getTableColumns(leads)).map(([key, col]) => [
      key,
      key in row ? row[key] : col.columnType === "PgArray" ? [] : null,
    ]),
  );
};

const updates = () => fake.writes().filter((q) => q.sql.startsWith('update "leads"'));

beforeEach(() => {
  fake.reset();
  m.admin = true;
  m.role = "owner";
  m.told = [];
  m.offered = 0;
  m.closed = 0;
  m.scheduled = [];
  fake.onUpdate(leads, () => [fullRow()]);
});

describe("advance — головна кнопка", () => {
  it("без входу — на сторінку входу", async () => {
    m.admin = false;
    await expect(advance(null, form({ id: ID }))).rejects.toThrow("REDIRECT:/admin/vhid");
  });

  it("«Прийняти» без фото й підпису — підказка, етап той самий", async () => {
    fake.onSelect(leads, () => [LEAD]);
    fake.onSelect(leadPhotos, () => [{ n: 0 }]);
    fake.onSelect(leadSignatures, () => [{ n: 0 }]);
    expect(await advance(null, form({ id: ID }))).toMatch(/фото.*підпис/);
    expect(updates()).toEqual([]);
  });

  it("з фото, але без підпису — просить підпис", async () => {
    fake.onSelect(leads, () => [LEAD]);
    fake.onSelect(leadPhotos, () => [{ n: 2 }]);
    fake.onSelect(leadSignatures, () => [{ n: 0 }]);
    expect(await advance(null, form({ id: ID }))).toMatch(/підпис/);
  });

  it("фото й підпис є — на діагностику", async () => {
    fake.onSelect(leads, () => [LEAD]);
    fake.onSelect(leadPhotos, () => [{ n: 1 }]);
    fake.onSelect(leadSignatures, () => [{ n: 1 }]);
    expect(await advance(null, form({ id: ID }))).toBeNull();
    expect(updates()[0].params).toEqual(expect.arrayContaining(["diagnostics"]));
  });

  it("«Надіслати ціну» без жодної роботи — не пускає", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, stage: "diagnostics" }]);
    fake.onSelect(leadItems, () => [{ n: 0 }]);
    expect(await advance(null, form({ id: ID }))).toMatch(/роботу/);
    expect(m.offered).toBe(0);
  });

  it("з роботою — погодження й ціна клієнту в Telegram", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, stage: "diagnostics", price: 1950 }]);
    fake.onSelect(leadItems, () => [{ n: 1 }]);
    expect(await advance(null, form({ id: ID }))).toBeNull();
    expect(updates()[0].params).toEqual(expect.arrayContaining(["approval"]));
    expect(m.offered).toBe(1);
    // Мовчатиме добу — буде нагадування
    expect(m.scheduled).toHaveLength(1);
    expect(m.scheduled[0][0]).toBe(ID);
  });

  it("«Видати» без усіх пунктів перевірки — не видає", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, stage: "ready", status: "ready", paymentMethod: "cash" }]);
    fake.onSelect(leadSignatures, () => [{ n: 1 }]);
    expect(await advance(null, form({ id: ID, check: ["Зарядка", "Екран"] }))).toMatch(/Перевірте/);
    expect(m.closed).toBe(0);
  });

  it("усе перевірено, оплата обрана, підпис є — закриває заявку", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, stage: "ready", status: "ready", paymentMethod: "card" }]);
    fake.onSelect(leadSignatures, () => [{ n: 1 }]);
    const all = ["Зарядка", "Екран", "Face ID / Touch ID", "Камери", "Звук", "Мережа"];
    expect(await advance(null, form({ id: ID, check: all }))).toBeNull();
    expect(m.closed).toBe(1);
  });

  it("без способу оплати — просить обрати", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, stage: "ready", status: "ready" }]);
    const all = ["Зарядка", "Екран", "Face ID / Touch ID", "Камери", "Звук", "Мережа"];
    expect(await advance(null, form({ id: ID, check: all }))).toMatch(/платить/);
  });

  it("на паузі — спершу «Продовжити»", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, flag: "paused" }]);
    expect(await advance(null, form({ id: ID }))).toMatch(/Продовжити/);
    expect(updates()).toEqual([]);
  });

  it("«Онлайн» — без фото й підпису одразу в роботу", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, channel: "online" }]);
    expect(await advance(null, form({ id: ID }))).toBeNull();
    expect(updates()[0].params).toEqual(expect.arrayContaining(["in_progress"]));
    // Магазину не пишемо
    expect(m.told).toEqual([]);
  });
});

describe("гроші", () => {
  it("передоплата — лише ціле додатне число", async () => {
    expect(await savePrepayment(form({ id: ID, amount: "-5" }))).toMatch(/ціле/);
    expect(await savePrepayment(form({ id: ID, amount: "abc" }))).toMatch(/ціле/);
    expect(fake.writes()).toEqual([]);
  });

  it("передоплата з сумою ставить спосіб і дату — галочки «внесено 0 ₴» більше немає", async () => {
    fake.onSelect(leads, () => [LEAD]);
    expect(await savePrepayment(form({ id: ID, amount: "300", method: "cash" }))).toBeNull();
    expect(updates()[0].sql).toMatch(/"prepayment" = \$1, "prepaid_at" = \$2, "prepayment_method" = \$3/);
    expect(updates()[0].params.slice(0, 3)).toEqual([300, expect.any(String), "cash"]);
  });

  it("передоплата без способу — підказка, нічого не пишемо", async () => {
    fake.onSelect(leads, () => [LEAD]);
    expect(await savePrepayment(form({ id: ID, amount: "300" }))).toMatch(/готівка, картка чи переказ/);
    expect(updates()).toEqual([]);
  });

  it("змінили суму передоплати — дата лишається першою", async () => {
    const first = new Date("2026-12-01T09:00:00Z");
    fake.onSelect(leads, () => [{ ...LEAD, prepayment: 300, prepaidAt: first, prepaymentMethod: "cash" }]);
    expect(await savePrepayment(form({ id: ID, amount: "500", method: "card" }))).toBeNull();
    expect(updates()[0].params.slice(0, 3)).toEqual([500, first.toISOString(), "card"]);
  });

  it("після оплати передоплату й спосіб оплати майстер не змінить", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, paidAt: new Date() }]);
    expect(await savePrepayment(form({ id: ID, amount: "300", method: "cash" }))).toMatch(/виправляє власник/);
    await savePayment(form({ id: ID, value: "card" }));
    expect(updates()).toEqual([]);
  });

  it("після оплати роботу не додати", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, paidAt: new Date() }]);
    expect(await addItem(form({ id: ID, kind: "work", title: "Екран", price: "100" }))).toMatch(/оплачено/);
    expect(fake.writes()).toEqual([]);
  });
});

describe("чипи й відмова", () => {
  it("зберігаються лише значення зі списку", async () => {
    await saveList(form({ id: ID, field: "problems", value: ["Екран", "<script>", "Батарея"] }));
    expect(updates()[0].params[0]).toBe('{"Екран","Батарея"}');
  });

  it("невідоме поле — нічого не пише", async () => {
    await saveList(form({ id: ID, field: "status", value: ["done"] }));
    expect(fake.writes()).toEqual([]);
  });

  it("відмова: позначка, статус «rejected», клієнт дізнається", async () => {
    fake.onSelect(leads, () => [{ ...LEAD, stage: "approval" }]);
    await refuse(form({ id: ID }));
    expect(updates()[0].params).toEqual(expect.arrayContaining(["refused", "rejected"]));
    expect(m.told).toEqual(["rejected"]);
  });
});

describe("пауза", () => {
  it("без причини — не ставиться", async () => {
    expect(await pause(form({ id: ID, reason: "  " }))).toMatch(/чекаємо/);
    expect(fake.writes()).toEqual([]);
  });

  it("з причиною — позначка й причина в заявці", async () => {
    expect(await pause(form({ id: ID, reason: "чекаємо оплату" }))).toBeNull();
    expect(updates()[0].params).toEqual(expect.arrayContaining(["paused", "чекаємо оплату"]));
  });
});

describe("перевірка вводу в діях", () => {
  it("кривий id — жодного запиту до бази", async () => {
    expect(await advance(null, form({ id: "1' or '1'='1" }))).toMatch(/не знайдено/);
    await saveList(form({ id: "abc", field: "problems", value: ["Екран"] }));
    expect(fake.queries).toEqual([]);
  });

  it("ціна «1e3» чи «-5» — не додається", async () => {
    fake.onSelect(leads, () => [LEAD]);
    expect(await addItem(form({ id: ID, kind: "work", title: "Екран", price: "1e3" }))).toMatch(/ціле/);
    expect(await addItem(form({ id: ID, kind: "work", title: "Екран", price: "-5" }))).toMatch(/ціле/);
    expect(fake.writes()).toEqual([]);
  });

  it("робота без ціни — просить ціну", async () => {
    fake.onSelect(leads, () => [LEAD]);
    expect(await addItem(form({ id: ID, kind: "work", title: "Екран", price: "" }))).toMatch(/ціну/);
  });

  it("IMEI з літерами — підказка, не зберігається", async () => {
    expect(await saveText(form({ id: ID, field: "imei", value: "35AB" }))).toMatch(/IMEI/);
    expect(fake.writes()).toEqual([]);
  });

  it("HTML під виглядом фото — у сховище не потрапляє", async () => {
    const f = form({ id: ID, slot: "front" });
    f.set("file", new File(["<html><script>alert(1)</script></html>"], "x.png", { type: "image/png" }));
    expect(await uploadPhoto(f)).toMatch(/лише фото/);
    expect(fake.writes()).toEqual([]);
  });
});

describe("fixMoney — «Виправити гроші» після оплати", () => {
  const PAID = {
    ...LEAD,
    stage: "issued",
    price: 1500,
    partsCost: 600,
    prepayment: 500,
    prepaidAt: new Date("2026-12-01T09:00:00Z"),
    prepaymentMethod: "cash",
    paymentMethod: "cash",
    paidAt: new Date("2026-12-05T15:00:00Z"),
  };
  const same = { id: ID, price: "1500", partsCost: "600", prepayment: "500", prepaymentMethod: "cash", paymentMethod: "cash", paid: "on" };

  it("майстру сервер відмовляє — навіть з підробленою формою", async () => {
    m.role = "master";
    fake.onSelect(leads, () => [PAID]);
    expect(await fixMoney(form({ ...same, price: "1" }))).toMatch(/лише власник/);
    expect(fake.writes()).toEqual([]);
  });

  it("власник: пишемо лише змінене, в історії «було → стало» і хто", async () => {
    fake.onSelect(leads, () => [PAID]);
    expect(await fixMoney(form({ ...same, price: "1700", paymentMethod: "card" }))).toBeNull();
    const [update, event] = fake.writes();
    expect(update.sql).toMatch(/^update "leads" set "price" = \$1, "payment_method" = \$2, "updated_at"/);
    expect(update.params.slice(0, 2)).toEqual([1700, "card"]);
    expect(event.sql).toMatch(/^insert into "lead_events"/);
    expect(event.params).toEqual(
      expect.arrayContaining([
        `Виправлено гроші: Ціна: ${(1500).toLocaleString("uk-UA")} ₴ → ${(1700).toLocaleString("uk-UA")} ₴; Чим оплатили решту: готівка → картка`,
        "b@x.ua",
      ]),
    );
  });

  it("нічого не змінили — нічого не пишемо", async () => {
    fake.onSelect(leads, () => [PAID]);
    expect(await fixMoney(form(same))).toBeNull();
    expect(fake.writes()).toEqual([]);
  });

  it("передоплата більша за ціну — підказка", async () => {
    fake.onSelect(leads, () => [PAID]);
    expect(await fixMoney(form({ ...same, prepayment: "2000" }))).toMatch(/не може бути більшою/);
    expect(fake.writes()).toEqual([]);
  });

  it("зняли «оплачено» — дата оплати стирається; поставили знову — береться сьогоднішня", async () => {
    fake.onSelect(leads, () => [PAID]);
    const unpaid: Record<string, string> = { ...same };
    delete unpaid.paid;
    expect(await fixMoney(form(unpaid))).toBeNull();
    expect(updates()[0].sql).toMatch(/set "paid_at" = \$1/);
    expect(updates()[0].params[0]).toBeNull();
  });
});

