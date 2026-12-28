/**
 * CI, перед e2e: прибирає з тестової бази ci лічильник входів тестових
 * акаунтів адмінки. Якщо база не ci — зупиняє запуск з помилкою.
 */
import { neon } from "@neondatabase/serverless";
import { ciDbProblem, e2eLoginSubjects, STRANGER_EMAIL } from "../e2e/helpers/loginLimit";

const url = process.env.DATABASE_URL;
const problem = ciDbProblem(url, process.env.E2E_DB_ENDPOINT);
if (problem) {
  console.error(`⛔ ${problem}`);
  process.exit(1);
}

const subjects = e2eLoginSubjects([process.env.ADMIN_EMAIL, process.env.ADMIN_EMAIL_2, STRANGER_EMAIL]);
const sql = neon(url!);
const removed = await sql`delete from rate_hits where subject = any(${subjects}) returning 1`;
console.log(`Лічильник входів e2e очищено: ${removed.length} записів.`);
