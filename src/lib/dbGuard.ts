/**
 * Захист від `db:push` у справжню базу. Адреса продакшн-бази в коді не
 * записана: її знає лише локальний файл .env.prod-db, а тут — тільки
 * порівняння двох рядків підключення.
 */

/**
 * Ендпоінт Neon з рядка підключення: «ep-…» без «-pooler». Через пулер і
 * напряму — та сама база, тож порівнюємо саме його. null — не адреса Neon.
 */
export function neonEndpoint(url: string): string | null {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  const m = /^(ep-[a-z0-9-]+?)(-pooler)?\./.exec(host);
  return m ? m[1] : null;
}

/**
 * Помилка, якщо `url` веде в продакшн-базу або перевірити це не можна; null —
 * можна працювати. Коли щось незрозуміло, зупиняємось: зайва відмова
 * безпечніша за зміну справжньої бази.
 */
export function productionDbProblem(url: string | undefined, productionUrls: string[]): string | null {
  if (!url) return "DATABASE_URL не задано.";

  const target = neonEndpoint(url);
  if (!target) return "Не вдалося прочитати адресу бази з DATABASE_URL.";

  const production = productionUrls.map(neonEndpoint).filter((e): e is string => e !== null);
  if (production.length === 0) {
    return "Не знайдено адреси продакшн-бази в .env.prod-db — не можу перевірити, що це не вона.";
  }

  if (production.includes(target)) {
    return "DATABASE_URL веде в ПРОДАКШН-базу. Для неї є окрема команда: npm run db:push:prod.";
  }
  return null;
}
