import { describe, expect, it } from "vitest";
import { neonEndpoint, productionDbProblem } from "@/lib/dbGuard";

// Вигадані адреси: справжніх рядків підключення в тестах немає
const PROD = "postgresql://user:secret@ep-prod-base-a1b2c3.c-10.us-east-1.aws.neon.tech/neondb?sslmode=require";
const PROD_POOLED = "postgresql://user:secret@ep-prod-base-a1b2c3-pooler.c-10.us-east-1.aws.neon.tech/neondb?sslmode=require";
const DEV = "postgresql://user:secret@ep-dev-copy-x9y8z7-pooler.c-10.us-east-1.aws.neon.tech/neondb?sslmode=require";

describe("neonEndpoint", () => {
  it("через пулер і напряму — один і той самий ендпоінт", () => {
    expect(neonEndpoint(PROD)).toBe("ep-prod-base-a1b2c3");
    expect(neonEndpoint(PROD_POOLED)).toBe("ep-prod-base-a1b2c3");
  });

  it("не адреса Neon або не адреса взагалі — null", () => {
    expect(neonEndpoint("postgresql://u:p@localhost:5432/db")).toBeNull();
    expect(neonEndpoint("не адреса")).toBeNull();
  });
});

describe("productionDbProblem", () => {
  it("гілка dev — можна", () => {
    expect(productionDbProblem(DEV, [PROD, PROD_POOLED])).toBeNull();
  });

  it("продакшн напряму чи через пулер — зупиняє", () => {
    expect(productionDbProblem(PROD, [PROD_POOLED])).toMatch(/ПРОДАКШН/);
    expect(productionDbProblem(PROD_POOLED, [PROD])).toMatch(/ПРОДАКШН/);
  });

  it("без DATABASE_URL — зупиняє", () => {
    expect(productionDbProblem(undefined, [PROD])).toMatch(/не задано/);
    expect(productionDbProblem("", [PROD])).toMatch(/не задано/);
  });

  it("незрозуміла адреса — зупиняє, а не пропускає", () => {
    expect(productionDbProblem("postgresql://u:p@localhost/db", [PROD])).toMatch(/Не вдалося прочитати/);
  });

  it("невідомо, яка база продакшн (.env.prod-db немає) — зупиняє", () => {
    expect(productionDbProblem(DEV, [])).toMatch(/\.env\.prod-db/);
    expect(productionDbProblem(DEV, ["сміття"])).toMatch(/\.env\.prod-db/);
  });

  it("повідомлення не містить рядка підключення", () => {
    const msg = productionDbProblem(PROD, [PROD]) ?? "";
    expect(msg).not.toContain("secret");
    expect(msg).not.toContain("ep-prod-base");
  });
});
