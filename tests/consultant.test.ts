import { describe, expect, it } from "vitest";
import * as script from "@/data/botScript";
import { services } from "@/data/services";
import { consult, newTalk, type Reply } from "@/lib/consultant";
import { findModel } from "@/lib/phoneModel";
import { understand } from "@/lib/topics";
import { MODELS, NAVIGATION, PHRASES } from "./chat-phrases";

/** Розмова з кількох повідомлень — відповіді по черзі */
async function chat(...texts: string[]): Promise<Reply[]> {
  const replies: Reply[] = [];
  let talk = newTalk;
  for (const text of texts) {
    const r = await consult(talk, text, []);
    replies.push(r);
    talk = r.talk;
  }
  return replies;
}
const last = async (...texts: string[]) => (await chat(...texts)).at(-1)!;

describe("розпізнавання теми — приклади у chat-phrases.ts", () => {
  const cases = Object.entries(PHRASES).flatMap(([topic, list]) => list.map((p) => [p, topic] as const));
  it.each(cases)("«%s» → %s", (phrase, topic) => {
    expect(understand(phrase).topic).toBe(topic);
  });
});

describe("модель телефона", () => {
  it.each(MODELS)("«%s» → %s", (phrase, name) => {
    expect(findModel(phrase)?.name ?? null).toBe(name);
  });
});

describe("фрази Фікса — за його інструкцією", () => {
  const words = (s: string) => s.match(/[\p{L}\p{N}][\p{L}\p{N}'’:-]*/gu)?.length ?? 0;
  const emoji = (s: string) => s.match(/\p{Extended_Pictographic}/gu) ?? [];
  const full = [
    ...Object.values(script.advice).flat().flatMap((a) => [...script.askModel, ...script.invite].map((end) => `${a} ${end}`)),
    ...script.gotModel, ...script.gotOnlyModel, ...script.noModel, ...script.book,
    ...Object.entries(script.talk).filter(([k]) => k !== "complaint").flatMap(([, v]) => v),
  ];

  it("до 35 слів і рівно один смайлик", () => {
    expect(full.filter((s) => words(s) > 35 || emoji(s).length !== 1)).toEqual([]);
  });

  it("небезпека — лише ⚠️ і до 80 слів", () => {
    const all = Object.values(script.danger).flat();
    expect(all.filter((s) => words(s) > 80 || emoji(s).join() !== "⚠")).toEqual([]);
  });

  it("скарга — вибачення, телефон і жодних смайликів", () => {
    for (const s of script.talk.complaint) {
      expect(s).toMatch(/вибачте|шкода/i);
      expect(s).toContain("063 116 43 77");
      expect(emoji(s)).toEqual([]);
      expect(words(s)).toBeLessThanOrEqual(35);
    }
  });

  it("😜 — лише на злам і образу", () => {
    for (const [topic, list] of Object.entries(script.talk)) {
      for (const s of list) expect(s.includes("😜"), s).toBe(topic === "hack" || topic === "insult");
    }
  });

  it("на кожну тему — щонайменше два варіанти", () => {
    const all = [...Object.values(script.danger), ...Object.values(script.advice), ...Object.values(script.talk)];
    expect(all.filter((v) => v.length < 2)).toEqual([]);
  });

  it("сум не називає", () => {
    expect([...full, ...script.talk.complaint].filter((s) => /грн|₴|\d+ ?гр/.test(s))).toEqual([]);
  });

  it("послуги — з тих, що є на сайті", () => {
    const titles = ["", ...services.map((s) => s.title)];
    expect(Object.values(script.serviceOf).filter((s) => !titles.includes(s))).toEqual([]);
  });
});

describe("навігація — приклади у chat-phrases.ts", () => {
  it.each(NAVIGATION)("«%s» → %j", async (phrase, hrefs) => {
    const r = await last(phrase);
    expect(r.links.map((l) => l.href)).toEqual(hrefs);
    // Форма сама не відкривається поверх сторінки, на яку щойно провели
    if (hrefs.length > 0) expect(r.autoOpen).toBe(false);
  });

  it("пам'ятає модель із попередніх повідомлень", async () => {
    const r = await last("розбив екран на 13", "а скільки коштує");
    expect(r.links[0]).toEqual({ label: "Ціни на iPhone 13", href: "/modeli/iphone-13" });
  });

  it("після переходу розмова йде далі", async () => {
    const r = await last("скільки коштує екран на 13", "хочу записатися");
    expect(r.autoOpen).toBe(true);
    expect(r.talk.booking.model).toBe("iPhone 13");
  });
});

describe("розмова", () => {
  it("поломка → питає модель → пропонує запис з усім, що дізнався", async () => {
    const [first, second] = await chat("розбив екран", "13");
    expect(first).toMatchObject({ offer: false, autoOpen: false });
    expect(first.say).toMatch(/модель/i);
    expect(second).toMatchObject({ offer: true, autoOpen: true });
    expect(second.talk.booking).toEqual({ service: "Заміна екрана", model: "iPhone 13", problem: "розбив екран" });
  });

  it("поломка й модель одразу — модель не перепитує", async () => {
    const r = await last("розбив екран на 13");
    expect(r.autoOpen).toBe(true);
    expect(r.say).not.toMatch(/модель/i);
  });

  it("«самсунг» без номера: раз уточнює, далі приймає", async () => {
    const [first, second] = await chat("самсунг не заряджається", "самсунг");
    expect(first.talk.askedModel).toBe(true);
    expect(second.autoOpen).toBe(true);
  });

  it("не знає моделі — все одно запис", async () => {
    expect((await last("розбив екран", "не знаю")).autoOpen).toBe(true);
  });

  it.each(["хочу поміняти екран", "заміна батареї", "треба замінити акумулятор на 11", "хочу записатися", "полагодьте телефон"])(
    "«%s» — кнопка й таймер", async (text) => {
      expect(await last(text)).toMatchObject({ offer: true, autoOpen: true });
    });

  it.each([
    "не треба записувати", "вже не потрібно", "телефон у воду не падав", "не хочу міняти екран", "не треба міняти батарею", "ремонт не потрібен", "скільки коштує екран?", "дякую", "привіт",
    "Чому так дорого?! Ви шахраї!", "ти дебіл", "не треба записувати, скажіть ціну",
  ])("«%s» — ні кнопка, ні таймер", async (text) => {
    expect(await last(text)).toMatchObject({ offer: false, autoOpen: false });
  });

  it("два питання разом — дві відповіді, один смайлик", async () => {
    const { say } = await last("Яка гарантія і коли ви працюєте?");
    expect(say).toContain("4 місяці");
    expect(say).toContain("18:00");
    expect(say.match(/\p{Extended_Pictographic}/gu)).toHaveLength(1);
  });

  it("хоче ремонт і питає ціну — відповідь і яскрава кнопка, але без таймера", async () => {
    expect(await last("хочу поміняти екран, скільки коштує?")).toMatchObject({ offer: true, autoOpen: false });
  });

  it("відмова після запрошення скасовує таймер", async () => {
    expect((await last("розбив екран на 13", "не треба записувати")).autoOpen).toBe(false);
    expect((await last("розбив екран на 13", "ні")).autoOpen).toBe(false);
    expect((await last("розбив екран на 13", "так")).autoOpen).toBe(true);
  });

  it.each(["упав у воду", "здувся акумулятор", "телефон димить", "хочу поміняти екран, він упав у воду"])(
    "небезпека «%s» — кнопка є, сама форма не відкриється", async (text) => {
      const r = await last(text);
      expect(r).toMatchObject({ offer: true, autoOpen: false });
      expect(r.say).toMatch(/^⚠️/);
    });

  it("після води не радить зарядку, хоч би що ще не працювало", async () => {
    for (const next of ["він не вмикається", "не заряджається", "швидко сідає", "екран не працює"]) {
      const r = await last("упав у воду", next);
      expect(r.say).toMatch(/^⚠️/);
      expect(r.talk.booking.service).toBe("Залив водою");
    }
  });

  it("не зрозумів: раз перепитує, вдруге дає запис і телефон, а після зрозумілого рахує заново", async () => {
    const [a, b, , d] = await chat("абракадабра", "бла бла", "привіт", "абракадабра");
    expect(a.offer).toBe(false);
    expect(b).toMatchObject({ offer: true, autoOpen: false });
    expect(b.say).toContain("063 116 43 77");
    expect(d.offer).toBe(false);
  });

  it("не повторює ту саму фразу поспіль", async () => {
    for (const list of Object.values(PHRASES)) {
      const [a, b] = await chat(list[0], list[0]);
      expect(a.say).not.toBe(b.say);
    }
  });

  it("паролі й картки в заявку не потрапляють", async () => {
    const r = await last("упав у воду, пароль 1234", "мій пароль 1234", "4149 4993 1234 5678");
    expect(r.talk.booking.problem).toBe("");
  });

  it("опис складається з повідомлень про поломку, не довший за ліміт", async () => {
    const r = await last("привіт", "не заряджається", "дякую", "і ще не чути в динаміку");
    expect(r.talk.booking.problem).toBe("не заряджається. і ще не чути в динаміку");
    expect((await last("не заряджається ".repeat(30), "не чути ".repeat(40))).talk.booking.problem.length).toBeLessThanOrEqual(500);
  });
});
