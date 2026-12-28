/**
 * Запускається перед `npm run db:push`: зупиняє команду, якщо DATABASE_URL
 * (з .env.local) веде в ту саму базу, що й .env.prod-db.
 */
import { existsSync, readFileSync } from "node:fs";
import { productionDbProblem } from "../src/lib/dbGuard";

const PROD_FILE = ".env.prod-db";

/** Усі значення змінних з адресами бази з .env.prod-db — без вбудованого dotenv */
function productionUrls(): string[] {
  if (!existsSync(PROD_FILE)) return [];
  return readFileSync(PROD_FILE, "utf8")
    .split("\n")
    .map((line) => /^(DATABASE_URL|DATABASE_URL_UNPOOLED)=["']?([^"'\s]+)/.exec(line.trim())?.[2])
    .filter((v): v is string => Boolean(v));
}

const problem = productionDbProblem(process.env.DATABASE_URL, productionUrls());
if (problem) {
  console.error(`\n⛔ db:push зупинено. ${problem}\n`);
  process.exit(1);
}
