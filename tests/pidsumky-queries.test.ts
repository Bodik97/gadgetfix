import { beforeEach, describe, expect, it, vi } from "vitest";
import { fake } from "./helpers/fakeDb";
import { leads } from "@/db/schema";

/**
 * Запити сторінки «Підсумки»: звідки прийшли заявки, скільки відмов і хто
 * скільки працює. Лише читання — перевіряємо, який SQL іде в базу і що
 * функція віддає рядки так, як їх повернула база.
 */

vi.mock("@/db", async () => {
  const { fake } = await import("./helpers/fakeDb");
  return { getDb: () => fake.db };
});

import { getLeadsBySource, getRefusals, getWorkload } from "@/db/adminStats";

const NOV = new Date("2026-10-31T22:00:00Z");
const DEC = new Date("2026-11-30T22:00:00Z");

/** SQL без зайвих пробілів, номерів параметрів і назви таблиці перед колонками */
const shape = (sql: string) => sql.replace(/\s+/g, " ").replace(/\$\d+/g, "$N").replace(/"leads"\./g, "");

beforeEach(() => fake.reset());

describe("getLeadsBySource — заявки за каналом на сайті", () => {
  it("лише свої заявки, створені в проміжку [від, до), згруповані за каналом", async () => {
    fake.onSelect(leads, () => []);
    await getLeadsBySource(NOV, DEC);

    const { sql, params } = fake.queries[0];
    const text = shape(sql);
    expect(text).toContain(`"channel" = $N`);
    expect(text).toContain(`("created_at" >= $N and "created_at" < $N)`);
    expect(text).toMatch(/group by "source"$/);
    expect(params).toContain("own");
    expect(params).toHaveLength(3);
  });

  it("без кінця проміжку — лише «від», без верхньої межі", async () => {
    fake.onSelect(leads, () => []);
    await getLeadsBySource(NOV);

    const { sql, params } = fake.queries[0];
    const text = shape(sql);
    expect(text).toContain(`"created_at" >= $N`);
    expect(text).not.toContain(`"created_at" <`);
    expect(params).toHaveLength(2);
  });

  it("віддає рядки так, як їх повернула база", async () => {
    fake.onSelect(leads, () => [
      { source: "landing", leads: 5 },
      { source: "mail-in", leads: 2 },
    ]);

    expect(await getLeadsBySource(NOV, DEC)).toEqual([
      { source: "landing", leads: 5 },
      { source: "mail-in", leads: 2 },
    ]);
  });
});

describe("getRefusals — створені заявки й відмови серед них", () => {
  it("відмова — старий статус «rejected» або позначка «refused»; лише свої за датою створення", async () => {
    fake.onSelect(leads, () => [{ created: 0, refused: 0 }]);
    await getRefusals(NOV, DEC);

    const { sql, params } = fake.queries[0];
    const text = shape(sql);
    expect(text).toContain(`count(*) filter (where "status" = 'rejected' or "flag" = 'refused')`);
    expect(text).toContain(`"channel" = $N`);
    expect(text).toContain(`("created_at" >= $N and "created_at" < $N)`);
    expect(params).toContain("own");
  });

  it("повертає один обʼєкт { created, refused }, а не масив", async () => {
    fake.onSelect(leads, () => [{ created: 12, refused: 3 }]);

    expect(await getRefusals(NOV)).toEqual({ created: 12, refused: 3 });
    expect(shape(fake.queries[0].sql)).not.toContain(`"created_at" <`);
  });
});

describe("getWorkload — у роботі й видано за майстром", () => {
  const notRefused = `("flag" is null or "flag" <> $N)`;
  // Як «Хто чим зайнятий» в «Огляді»: усе невидане й без відмови — нова, готова, на паузі
  const working = `("stage" <> $N and ${notRefused})`;

  it("«у роботі» — усі невидані заявки без відмови, незалежно від етапу й дат", async () => {
    fake.onSelect(leads, () => []);
    await getWorkload(NOV, DEC);

    const { sql, params } = fake.queries[0];
    const text = shape(sql);
    expect(text).toContain(`count(*) filter (where ${working})`);
    expect(params).not.toContain("in_progress");
    expect(params).toContain("issued");
    expect(params).toContain("refused");
  });

  it("WHERE — «у роботі» АБО «видано»; групування за майстром", async () => {
    fake.onSelect(leads, () => []);
    await getWorkload(NOV, DEC);

    const text = shape(fake.queries[0].sql);
    const issued = `("stage" = $N and ${notRefused} and ("issued_at" >= $N and "issued_at" < $N))`;
    expect(text).toContain(`where (${working} or ${issued})`);
    expect(text).toMatch(/group by "assignee"$/);
    // Обидва канали — фільтра за каналом немає
    expect(text).not.toContain(`"channel"`);
  });

  it("без кінця проміжку «видано» рахується від дати й далі", async () => {
    fake.onSelect(leads, () => []);
    await getWorkload(NOV);

    const text = shape(fake.queries[0].sql);
    const issued = `("stage" = $N and ${notRefused} and "issued_at" >= $N)`;
    expect(text).toContain(`count(*) filter (where ${issued})`);
    expect(text).not.toContain(`"issued_at" <`);
  });

  it("віддає рядки за майстрами, зокрема без майстра (null)", async () => {
    fake.onSelect(leads, () => [
      { assignee: "Богдан", inWork: 2, issued: 3, issuedSum: 7500 },
      { assignee: null, inWork: 1, issued: 0, issuedSum: 0 },
    ]);

    expect(await getWorkload(NOV, DEC)).toEqual([
      { assignee: "Богдан", inWork: 2, issued: 3, issuedSum: 7500 },
      { assignee: null, inWork: 1, issued: 0, issuedSum: 0 },
    ]);
  });
});
