import * as script from "@/data/botScript";
import { findModel } from "./phoneModel";
import { isDanger, isInfo, isSymptom, understand, type Danger } from "./topics";
import { LIMITS } from "./validate";

/**
 * Хто відповідає клієнту в чаті. Зараз — безкоштовні правила: тему шукає
 * topics.ts, слова бере з botScript.ts, назовні нічого не надсилається.
 *
 * Це єдине місце, де пізніше підключити Claude API: `consult` замість правил
 * надішле `history` і `text` на свій сервер (ключ — лише там). Позначку [ЗАПИС]
 * сервер прибирає з тексту й повертає як `autoOpen: true`. Вікно чату, кнопка
 * «Записатись» і таймер лишаються як є; додати треба буде обробку збою мережі.
 */

export type Line = { from: "bot" | "me"; text: string };

/** Що вже відомо — підставляється у форму запису */
export type Booking = { service: string; model: string; problem: string };

export type Talk = {
  booking: Booking;
  /** Поломку вже зрозуміли */
  known: boolean;
  /** Телефон намок, здувся чи димить: далі жодних порад на кшталт «поставте на зарядку» */
  danger: Danger | null;
  /** Щойно спитали модель */
  askedModel: boolean;
  /** Щойно запропонували записатись: «так» — згода */
  invited: boolean;
  /** Скільки разів поспіль не зрозуміли */
  misses: number;
  /** Який варіант фрази брати наступним — окремо для кожної теми */
  used: Record<string, number>;
};

export type Reply = {
  say: string;
  talk: Talk;
  /** Виділити кнопку «Записатись» */
  offer: boolean;
  /** Форма може відкритись сама, коли клієнт не натиснув */
  autoOpen: boolean;
};

export const newTalk: Talk = {
  booking: { service: "", model: "", problem: "" },
  known: false,
  danger: null,
  askedModel: false,
  invited: false,
  misses: 0,
  used: {},
};

// Історія правилам не потрібна, але знадобиться Claude — тож чат передає її вже зараз
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function consult(talk: Talk, text: string, history: Line[]): Promise<Reply> {
  const u = understand(text);
  const model = findModel(text, talk.askedModel);
  const used = { ...talk.used };

  const pick = (key: string, variants: string[]) => {
    const n = used[key] ?? 0;
    used[key] = n + 1;
    return variants[n % variants.length];
  };

  const booking = { ...talk.booking };
  if (model && (model.exact || !booking.model)) booking.model = model.name;
  const broken = isDanger(u.topic) ? u.topic : u.symptom;
  const danger = isDanger(u.topic) ? u.topic : talk.danger;
  // Після води послуга лишається «Залив водою», хоч би що ще не працювало
  if (danger) booking.service = script.serviceOf[danger];
  else if (broken) booking.service = script.serviceOf[broken];

  // Слова клієнта про поломку — майстрові. Паролі й картки туди не потрапляють
  const aboutRepair = broken !== null || (u.wants && u.topic !== "book") || u.topic === "vague" || u.topic === "unknown";
  if (aboutRepair && !u.secret && !(model && u.topic === "unknown")) {
    booking.problem = [booking.problem, text].filter(Boolean).join(". ").slice(0, LIMITS.problem);
  }

  const known = talk.known || broken !== null;
  // «Самсунг» без номера приймаємо, якщо модель уже питали
  const modelKnown = Boolean(booking.model) && (model?.exact || talk.askedModel || (!model && Boolean(talk.booking.model)));

  const reply = (say: string, next: Partial<Talk> & { offer?: boolean; autoOpen?: boolean } = {}): Reply => {
    const { offer = false, autoOpen = false, ...rest } = next;
    return {
      say: say.replace("{model}", booking.model),
      talk: { booking, known, danger, askedModel: false, invited: false, misses: 0, used, ...rest },
      offer: offer || autoOpen,
      autoOpen,
    };
  };
  const ready = { offer: true, autoOpen: true, invited: true };

  if (isDanger(u.topic)) return reply(pick(u.topic, script.danger[u.topic]), { offer: true });
  if (danger && isSymptom(u.topic) && !u.wants) return reply(pick(danger, script.danger[danger]), { offer: true });

  if (isInfo(u.topic)) {
    const first = pick(u.topic, script.talk[u.topic]);
    // Смайлик — один на відповідь, тож із другої частини прибираємо
    const second = u.also && pick(u.also, script.talk[u.also]).replace(/ ?\p{Extended_Pictographic}/gu, (m, at: number, all: string) => (/^\s*\p{Lu}/u.test(all.slice(at + m.length)) ? "." : ""));
    return reply([first, second].filter(Boolean).join(" "), u.wants ? ready : {});
  }

  switch (u.topic) {
    case "secret":
    case "hack":
    case "complaint":
    case "insult":
    case "decline":
    case "human":
    case "thanks":
    case "greeting":
    case "other":
      // «Привіт, у мене 13» — про модель відповідаємо нижче
      if (model && (u.topic === "greeting" || u.topic === "thanks")) break;
      return reply(pick(u.topic, script.talk[u.topic]));

    case "book":
      return reply(pick("book", script.book), ready);

    case "no":
      if (talk.invited) return reply(pick("decline", script.talk.decline));
      return reply(pick("ok", script.talk.ok));

    case "yes":
      if (talk.invited) return reply(pick("book", script.book), ready);
      return reply(pick("ok", script.talk.ok));

    case "dontknow":
      if (talk.askedModel) return reply(pick("noModel", script.noModel), ready);
      break;
  }

  if (u.wants) return reply(pick("book", script.book), ready);

  if (isSymptom(u.topic)) {
    const tip = pick(u.topic, script.advice[u.topic]);
    return modelKnown
      ? reply(`${tip} ${pick("invite", script.invite)}`, ready)
      : reply(`${tip} ${pick("askModel", script.askModel)}`, { askedModel: true });
  }

  if (model) {
    if (!known) return reply(pick("gotOnlyModel", script.gotOnlyModel));
    return reply(pick("gotModel", script.gotModel), ready);
  }

  const misses = talk.misses + 1;
  return misses === 1
    ? reply(pick("again", script.talk.again), { misses })
    : reply(pick("giveUp", script.talk.giveUp), { misses, offer: true });
}
