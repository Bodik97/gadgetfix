import { describe, expect, it } from "vitest";
import { averageCheck, averageNote, ofLeads, percent, SOURCE_LABEL, sumByCategory, toBars, weekRanges, workloadRows } from "@/lib/pidsumky";

describe("averageCheck", () => {
  it("виручка ділиться на кількість робіт і округлюється", () => {
    expect(averageCheck(5000, 3)).toBe(1667);
  });

  it("без оплачених робіт — null, а не ділення на нуль", () => {
    expect(averageCheck(0, 0)).toBeNull();
    expect(averageCheck(1200, 0)).toBeNull();
  });
});

describe("percent", () => {
  it("частка в цілих відсотках", () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(2, 3)).toBe(67);
    expect(percent(0, 5)).toBe(0);
  });

  it("порожнє ціле — null", () => {
    expect(percent(0, 0)).toBeNull();
  });
});

describe("toBars", () => {
  it("від більшого до меншого, ширина — від найбільшого", () => {
    const bars = toBars([
      { key: "a", label: "А", value: 50 },
      { key: "b", label: "Б", value: 200 },
      { key: "c", label: "В", value: 100 },
    ]);
    expect(bars.map((b) => [b.key, b.width])).toEqual([
      ["b", 100],
      ["c", 50],
      ["a", 25],
    ]);
  });

  it("нулі прибирає, а крихітна частка все одно видима", () => {
    const bars = toBars([
      { key: "big", label: "Багато", value: 10000 },
      { key: "tiny", label: "Мало", value: 1 },
      { key: "zero", label: "Нуль", value: 0 },
    ]);
    expect(bars.map((b) => b.key)).toEqual(["big", "tiny"]);
    expect(bars[1].width).toBe(2);
  });

  it("порожній список — порожньо", () => {
    expect(toBars([])).toEqual([]);
  });
});

describe("sumByCategory", () => {
  it("складає суми однієї статті", () => {
    const totals = sumByCategory([
      { category: "rent", amount: 3000 },
      { category: "ads", amount: 500 },
      { category: "rent", amount: 1000 },
    ]);
    expect(totals).toEqual(
      expect.arrayContaining([
        { category: "rent", total: 4000 },
        { category: "ads", total: 500 },
      ]),
    );
    expect(totals).toHaveLength(2);
  });

  it("без витрат — порожньо", () => {
    expect(sumByCategory([])).toEqual([]);
  });
});

describe("workloadRows", () => {
  const names = { "a@x": "Андріан", "b@x": "Богдан" };

  it("імена замість пошти, хто більше видав — вище, без майстра — унизу", () => {
    const rows = workloadRows(
      [
        { assignee: null, inWork: 2, issued: 5, issuedSum: 9000 },
        { assignee: "b@x", inWork: 3, issued: 1, issuedSum: 1500 },
        { assignee: "a@x", inWork: 0, issued: 4, issuedSum: 6000 },
      ],
      names,
    );
    expect(rows.map((r) => r.name)).toEqual(["Андріан", "Богдан", "Без майстра"]);
  });

  it("при однаковій видачі вище той, у кого більше в роботі", () => {
    const rows = workloadRows(
      [
        { assignee: "a@x", inWork: 1, issued: 2, issuedSum: 0 },
        { assignee: "b@x", inWork: 4, issued: 2, issuedSum: 0 },
      ],
      names,
    );
    expect(rows.map((r) => r.name)).toEqual(["Богдан", "Андріан"]);
  });

  it("пошта поза командою лишається поштою", () => {
    const [row] = workloadRows([{ assignee: "old@x", inWork: 1, issued: 0, issuedSum: 0 }], names);
    expect(row.name).toBe("old@x");
  });

  it("порожньо — порожньо", () => {
    expect(workloadRows([], names)).toEqual([]);
  });
});

describe("SOURCE_LABEL", () => {
  it("у кожного каналу є підпис", () => {
    expect(Object.keys(SOURCE_LABEL).sort()).toEqual(["landing", "mail-in", "manual", "model", "services"]);
    expect(Object.values(SOURCE_LABEL).every((l) => l.length > 0)).toBe(true);
  });
});

describe("weekRanges", () => {
  it("сьогодні й шість днів перед ним, межі — київська північ", () => {
    // 28 грудня, 10:00 у Києві (UTC+2)
    const { current, previous } = weekRanges(new Date("2026-12-28T08:00:00Z"));
    expect(current.from.toISOString()).toBe("2026-12-21T22:00:00.000Z");
    expect(previous.from.toISOString()).toBe("2026-12-14T22:00:00.000Z");
    expect(previous.to).toEqual(current.from);
  });

  it("пізно ввечері за UTC — це вже наступний київський день", () => {
    // 23:30 UTC 27 грудня = 01:30 28 грудня в Києві
    const { current } = weekRanges(new Date("2026-12-27T23:30:00Z"));
    expect(current.from.toISOString()).toBe("2026-12-21T22:00:00.000Z");
  });

  it("через перехід на літній час доба коротша, але межа однаково на північ", () => {
    // 2 квітня 2026, Київ уже UTC+3; тиждень починається 27 березня (ще UTC+2)
    const { current } = weekRanges(new Date("2026-04-02T09:00:00Z"));
    expect(current.from.toISOString()).toBe("2026-03-26T22:00:00.000Z");
  });
});

describe("підписи з відмінюванням", () => {
  it("середній чек: з 1 оплаченої роботи, з 2 і з 5 оплачених робіт", () => {
    expect(averageNote(1500, 1)).toBe("з 1 оплаченої роботи");
    expect(averageNote(3000, 2)).toBe("з 2 оплачених робіт");
    expect(averageNote(9000, 5)).toBe("з 5 оплачених робіт");
    expect(averageNote(9000, 21)).toBe("з 21 оплаченої роботи");
  });

  it("гроші є, а завершених оплат немає — це лише передоплати", () => {
    expect(averageNote(500, 0)).toBe("поки лише передоплати");
  });

  it("ні грошей, ні оплат", () => {
    expect(averageNote(0, 0)).toBe("оплачених робіт ще немає");
  });

  it("з 1 заявки, з 2 заявок, з 5 заявок, з 21 заявки", () => {
    expect(ofLeads(1)).toBe("з 1 заявки");
    expect(ofLeads(2)).toBe("з 2 заявок");
    expect(ofLeads(5)).toBe("з 5 заявок");
    expect(ofLeads(21)).toBe("з 21 заявки");
  });
});
