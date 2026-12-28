import { beforeEach, describe, expect, it, vi } from "vitest";
import { fake } from "./helpers/fakeDb";
import { cashShifts, expenses, leads } from "@/db/schema";

/**
 * Зміна каси: права перевіряє сервер, майстер не отримує очікуваної суми,
 * друга відкрита зміна не проходить.
 */

const m = vi.hoisted(() => ({ role: "master" as "owner" | "master" }));

vi.mock("@/db", () => ({ getDb: () => fake.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/admin", () => ({
  currentAdmin: async () =>
    m.role === "owner"
      ? { name: "Богдан", email: "owner@x.ua", role: "owner" }
      : { name: "Андріан", email: "master@x.ua", role: "master" },
}));

import { closeShift, openShift } from "@/app/admin/zmina/actions";

const SHIFT_ID = "22222222-2222-2222-2222-222222222222";
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

const shift = (over: Record<string, unknown> = {}) => ({
  id: SHIFT_ID,
  master: "master@x.ua",
  openedAt: new Date("2026-12-28T08:00:00Z"),
  openingCash: 500,
  closedAt: null,
  closedBy: null,
  collected: 0,
  countedCash: null,
  expectedCash: null,
  note: null,
  ...over,
});

/** Відкрита зміна, остання закрита й гроші за зміну — як їх бачить база */
function db({
  open = null as ReturnType<typeof shift> | null,
  last = null as ReturnType<typeof shift> | null,
  pay = [] as Record<string, unknown>[],
  spent = [] as Record<string, unknown>[],
} = {}) {
  fake.onSelect(cashShifts, (q) => {
    if (/"closed_at" is null/.test(q.sql) && !/"id" = /.test(q.sql)) return open ? [open] : [];
    if (/"closed_at" is not null/.test(q.sql)) return last ? [last] : [];
    return open ? [open] : [];
  });
  fake.onSelect(leads, () => pay);
  fake.onSelect(expenses, () => spent);
  // update … returning: зміну закрито (умова closed_at is null спрацювала)
  fake.onUpdate(cashShifts, () => [{ id: SHIFT_ID }]);
}

const writes = () => fake.writes().filter((q) => /cash_shifts/.test(q.sql));

beforeEach(() => {
  fake.reset();
  m.role = "master";
});

describe("openShift", () => {
  it("першу зміну майстер не відкриє — розмін вписує власник", async () => {
    db();
    expect(await openShift(null, form({ opening: "100" }))).toMatch(/Першу зміну відкриває власник/);
    expect(writes()).toEqual([]);
  });

  it("власник відкриває першу: без розміну — підказка; з 0 — відкрито", async () => {
    m.role = "owner";
    db();
    expect(await openShift(null, form({}))).toMatch(/Впишіть розмін/);
    expect(await openShift(null, form({ opening: "0" }))).toBeNull();
    const [insert] = writes();
    expect(insert.sql).toMatch(/^insert into "cash_shifts"/);
    expect(insert.params).toEqual(expect.arrayContaining(["owner@x.ua", 0]));
  });

  it("далі розмін підставляється сам — вписане майстром ігнорується", async () => {
    db({ last: shift({ closedAt: new Date("2026-12-27T20:00:00Z"), countedCash: 700 }) });
    expect(await openShift(null, form({ opening: "99999" }))).toBeNull();
    expect(writes()[0].params).toEqual(expect.arrayContaining(["master@x.ua", 700]));
  });

  it("друга відкрита зміна: є відкрита — відмова без запису", async () => {
    db({ open: shift() });
    expect(await openShift(null, form({}))).toMatch(/вже відкрито/);
    expect(writes()).toEqual([]);
  });

  it("друга відкрита зміна одночасно: база відмовляє унікальним індексом — зрозуміла підказка", async () => {
    db({ last: shift({ closedAt: new Date(), countedCash: 0 }) });
    // Між перевіркою й записом хтось встиг відкрити: Postgres відповідає кодом 23505
    const duplicate = Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
    const insert = vi.spyOn(fake.db, "insert").mockImplementation(
      () => ({ values: () => Promise.reject(new Error("Failed query", { cause: duplicate })) }) as never,
    );
    expect(await openShift(null, form({}))).toMatch(/щойно відкрив хтось інший/);
    insert.mockRestore();
  });
});

describe("closeShift", () => {
  const prevClosed = new Date("2026-12-27T20:00:00Z");

  it("майстер не закриє чужу зміну — підроблена форма теж не пройде", async () => {
    db({ open: shift({ master: "owner@x.ua" }) });
    expect(await closeShift(null, form({ id: SHIFT_ID, counted: "100" }))).toMatch(/лише свою/);
    expect(writes()).toEqual([]);
  });

  it("без «скільки готівки в касі» — підказка, що вписати", async () => {
    db({ open: shift() });
    expect(await closeShift(null, form({ id: SHIFT_ID, counted: "" }))).toMatch(/Впишіть, скільки готівки/);
    expect(await closeShift(null, form({ id: SHIFT_ID, counted: "сто" }))).toMatch(/Впишіть, скільки готівки/);
    expect(writes()).toEqual([]);
  });

  it("майстер закриває свою: очікуване рахує сервер, а майстру нічого не повертає", async () => {
    db({
      open: shift(),
      last: shift({ closedAt: prevClosed, countedCash: 500 }),
      // 300 готівкою передоплатою (між змінами — теж рахується), 1000 карткою
      pay: [
        { price: 2000, prepayment: 300, prepaidAt: new Date("2026-12-28T07:00:00Z"), paidAt: null, paymentMethod: null, prepaymentMethod: "cash" },
        { price: 1000, prepayment: null, prepaidAt: null, paidAt: new Date("2026-12-28T12:00:00Z"), paymentMethod: "card", prepaymentMethod: null },
      ],
      spent: [
        { amount: 100, method: "cash" },
        { amount: 40, method: null },
      ],
    });
    const result = await closeShift(null, form({ id: SHIFT_ID, counted: "450", collected: "200", note: "купив скотч" }));
    expect(result).toBeNull();

    const [update] = writes();
    expect(update.sql).toMatch(/^update "cash_shifts" set "closed_at" = \$1, "closed_by" = \$2, "collected" = \$3, "counted_cash" = \$4, "expected_cash" = \$5, "note" = \$6/);
    expect(update.sql).toMatch(/"closed_at" is null/);
    // 500 розмін + 300 готівкою − 100 готівкових витрат − 200 забрали; витрата без способу не віднімається
    expect(update.params.slice(1, 6)).toEqual(["master@x.ua", 200, 450, 500, "купив скотч"]);
  });

  it("власник закриває забуту зміну майстра — видно, хто закрив", async () => {
    m.role = "owner";
    db({ open: shift(), last: shift({ closedAt: prevClosed, countedCash: 500 }) });
    expect(await closeShift(null, form({ id: SHIFT_ID, counted: "500" }))).toBeNull();
    expect(writes()[0].params.slice(1, 5)).toEqual(["owner@x.ua", 0, 500, 500]);
  });

  it("вже закриту зміну не закрити вдруге", async () => {
    db({ open: shift({ closedAt: new Date() }) });
    expect(await closeShift(null, form({ id: SHIFT_ID, counted: "1" }))).toMatch(/вже закрито/);
    expect(writes()).toEqual([]);
  });
});
