import { neonEndpoint } from "../../src/lib/dbGuard";

/**
 * Лічильник спроб входу в адмінку (rate_hits) лежить у базі ci, спільній для
 * всіх запусків CI. Кожен запуск входить кількома тестовими акаунтами, тож
 * кілька запусків за 15 хвилин впираються в ліміт сайту. Перед e2e чистимо
 * лише записи тестових акаунтів — сам ліміт лишається як є.
 */

/** Пошта, якої немає серед майстрів: тест «коду не надсилаємо» (admin.spec.ts) */
export const STRANGER_EMAIL = "chuzhyj+clerk_test@example.com";

/**
 * Адреса, з якої тест ходить на сайт у CI: сервер запущено на тій самій машині.
 * Справжня людина з такої адреси прийти не може.
 */
const LOOPBACK = ["::1", "127.0.0.1", "::ffff:127.0.0.1"];

/** Помилка, якщо `url` не веде в базу `expected` (ендпоінт гілки ci); null — можна */
export function ciDbProblem(url: string | undefined, expected: string | undefined): string | null {
  if (!expected) return "Не задано E2E_DB_ENDPOINT — не знаю, яка база тестова.";
  if (!url) return "DATABASE_URL не задано.";
  const actual = neonEndpoint(url);
  if (!actual) return "Не вдалося прочитати адресу бази з DATABASE_URL.";
  if (actual !== expected) return "DATABASE_URL веде не в тестову гілку ci — нічого не чищу.";
  return null;
}

/**
 * Точні ключі rate_hits, які створюють e2e-входи: пошта тестового акаунта з
 * локальної адреси і сама локальна адреса. Лише пошти «+clerk_test» — інакше
 * помилка: справжню пошту не чистимо ніколи.
 */
export function e2eLoginSubjects(emails: (string | undefined)[]): string[] {
  const mails = emails.map((e) => (e ?? "").trim().toLowerCase());
  const wrong = mails.find((m) => !/^[^@\s]+\+clerk_test@[^@\s]+$/.test(m));
  if (wrong !== undefined) throw new Error("Чистити можна лише тестові пошти «+clerk_test».");

  return [
    ...mails.flatMap((m) => LOOPBACK.map((ip) => `login:email:${m}:${ip}`)),
    ...LOOPBACK.map((ip) => `login:ip:${ip}`),
  ];
}
