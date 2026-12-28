import { describe, expect, it } from "vitest";
import { ciDbProblem, e2eLoginSubjects, STRANGER_EMAIL } from "../e2e/helpers/loginLimit";

// Вигадані адреси: справжніх рядків підключення в тестах немає
const CI = "postgresql://u:secret@ep-ci-test-a1b2-pooler.c-10.us-east-1.aws.neon.tech/neondb";
const OTHER = "postgresql://u:secret@ep-prod-base-x9y8.c-10.us-east-1.aws.neon.tech/neondb";

describe("ciDbProblem", () => {
  it("тестова гілка ci — можна", () => {
    expect(ciDbProblem(CI, "ep-ci-test-a1b2")).toBeNull();
  });

  it("інша база — зупиняє", () => {
    expect(ciDbProblem(OTHER, "ep-ci-test-a1b2")).toMatch(/не в тестову/);
  });

  it("незрозуміло — теж зупиняє", () => {
    expect(ciDbProblem(CI, undefined)).toMatch(/E2E_DB_ENDPOINT/);
    expect(ciDbProblem(CI, "")).toMatch(/E2E_DB_ENDPOINT/);
    expect(ciDbProblem(undefined, "ep-ci-test-a1b2")).toMatch(/не задано/);
    expect(ciDbProblem("postgresql://u:p@localhost/db", "ep-ci-test-a1b2")).toMatch(/Не вдалося/);
  });

  it("повідомлення без рядка підключення", () => {
    expect(ciDbProblem(OTHER, "ep-ci-test-a1b2")).not.toContain("secret");
  });
});

describe("e2eLoginSubjects", () => {
  it("лише точні ключі тестових пошт і локальної адреси — як їх пише prepareAdminSignIn", () => {
    const s = e2eLoginSubjects(["E2E-Owner+clerk_test@example.com", STRANGER_EMAIL]);
    expect(s).toContain("login:email:e2e-owner+clerk_test@example.com:::1");
    expect(s).toContain("login:email:chuzhyj+clerk_test@example.com:127.0.0.1");
    expect(s).toContain("login:ip:::1");
    // Жодних шаблонів: «_» у clerk_test не має стати підстановкою
    expect(s.every((k) => !k.includes("%"))).toBe(true);
    expect(s.filter((k) => k.startsWith("login:ip:"))).toEqual(["login:ip:::1", "login:ip:127.0.0.1", "login:ip:::ffff:127.0.0.1"]);
  });

  it("справжня пошта чи порожньо — відмова, нічого не чистимо", () => {
    expect(() => e2eLoginSubjects(["owner@gadgetfix.ua"])).toThrow(/clerk_test/);
    expect(() => e2eLoginSubjects([undefined])).toThrow(/clerk_test/);
    expect(() => e2eLoginSubjects(["a+clerk_test@x.com", "b@x.com"])).toThrow(/clerk_test/);
  });
});
