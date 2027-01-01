import { expect, test, type Page } from "@playwright/test";
import { pages, servicePage } from "../src/data/botPages";
import { services } from "../src/data/services";

/** Хмаринка, кнопки на сторінки й розмова, що переживає перехід */
test.describe.configure({ timeout: 60_000 });

const chat = (page: Page) => page.getByRole("region", { name: "Консультація" });
const launcher = (page: Page) => page.getByRole("button", { name: "Консультація" });
const bubble = (page: Page) => page.getByRole("button", { name: /Привіт! Я Фікс/ });

async function write(page: Page, text: string) {
  await chat(page).getByLabel("Повідомлення").fill(text);
  await chat(page).getByRole("button", { name: "Надіслати" }).click();
  await expect(chat(page).getByLabel("Фікс друкує")).toBeHidden();
}

test("кожна сторінка й розділ, куди веде Фікс, існують", async ({ request }) => {
  const hrefs = [
    ...Object.values(pages).map((p) => p.href),
    ...services.flatMap((s) => [servicePage(s.title)!.href, servicePage(s.title, "#vhodyt")!.href]),
  ];
  const html = new Map<string, string>();
  for (const path of new Set(hrefs.map((h) => h.split("#")[0]))) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    html.set(path, await res.text());
  }
  for (const href of hrefs) {
    const [path, id] = href.split("#");
    if (id) expect(html.get(path)!.includes(`id="${id}"`), href).toBe(true);
  }
});

test.describe("переходи", () => {
  test("сама сторінка не змінюється; кнопка веде, розмова лишається й триває", async ({ page, isMobile }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await launcher(page).click();
    await write(page, "розбив екран на 13");
    await write(page, "а скільки коштує");
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(/\/$/);

    await chat(page).getByRole("link", { name: /Ціни на iPhone 13/ }).click();
    await expect(page).toHaveURL(/\/modeli\/iphone-13$/);
    // На телефоні чат згортається, щоб показати сторінку
    if (isMobile) {
      await expect(chat(page)).toBeHidden();
      await launcher(page).click();
    }
    await expect(chat(page).getByText("розбив екран на 13")).toBeVisible();
    await write(page, "хочу записатися");
    await chat(page).getByRole("button", { name: "Записатись" }).click();
    await expect(page.getByRole("dialog").getByLabel("Модель")).toHaveValue("iPhone 13");
  });

  test("розмова переживає оновлення, «Почати спочатку» її стирає, пароль не зберігається", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await launcher(page).click();
    await write(page, "де мій телефон");
    await write(page, "мій пароль 9876");
    await page.reload({ waitUntil: "networkidle" });
    await launcher(page).click();
    await expect(chat(page).getByText("де мій телефон")).toBeVisible();
    await expect(chat(page).getByRole("link", { name: /Перевірити статус/ })).toHaveAttribute("href", "/#status");
    await expect(chat(page).getByText(/9876/)).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }))).not.toContain("9876");

    await chat(page).getByRole("button", { name: "Почати спочатку" }).click();
    await page.reload({ waitUntil: "networkidle" });
    await launcher(page).click();
    await expect(chat(page).getByText("де мій телефон")).toBeHidden();
  });

  test("підказка «Записатись» одразу відкриває форму", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await launcher(page).click();
    await chat(page).getByRole("button", { name: "Записатись" }).click();
    await expect(page.getByRole("dialog", { name: /Залиште номер/ })).toBeVisible();
  });
});

test.describe("хмаринка", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
  });

  /** Вміст сторінки прибираємо: що опиниться під хмаринкою, вирішує сам тест */
  async function visit(page: Page) {
    await page.goto("/personalni-dani", { waitUntil: "networkidle" });
    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>("main, footer")) el.style.visibility = "hidden";
    });
  }

  test("з'являється через 5 секунд, натискання відкриває чат, удруге за візит її немає", async ({ page }) => {
    await visit(page);
    await expect(bubble(page)).toBeHidden();
    await page.clock.runFor(7_000);
    await expect(bubble(page)).toBeVisible();
    await bubble(page).click();
    await expect(chat(page)).toBeVisible();

    await chat(page).getByRole("button", { name: "Закрити" }).click();
    await visit(page);
    await page.clock.runFor(8_000);
    await expect(bubble(page)).toBeHidden();
  });

  test("закрили хрестиком — мовчить 7 днів, на восьмий з'являється", async ({ page }) => {
    await visit(page);
    await page.clock.runFor(7_000);
    await page.getByRole("button", { name: "Закрити підказку" }).click();
    await expect(bubble(page)).toBeHidden();
    await expect(chat(page)).toBeHidden();

    for (const [days, shown] of [[6, false], [8, true]] as const) {
      // Новий візит: сховище вкладки порожнє, а дата закриття — давніша
      await page.evaluate((d) => {
        sessionStorage.clear();
        localStorage.setItem("chat-bubble-closed", String(Date.now() - d * 24 * 60 * 60 * 1000));
      }, days);
      await visit(page);
      await page.clock.runFor(7_000);
      await expect(bubble(page)).toBeVisible({ visible: shown });
      expect(await page.evaluate(() => localStorage.getItem("chat-bubble-closed") === null)).toBe(shown);
    }
  });

  test("чат уже відкривали — хмаринки немає", async ({ page }) => {
    await visit(page);
    await launcher(page).click();
    await chat(page).getByRole("button", { name: "Закрити" }).click();
    await page.clock.runFor(8_000);
    await expect(bubble(page)).toBeHidden();
  });

  test("не накриває кнопки: чекає, доки місце звільниться", async ({ page }) => {
    await visit(page);
    await page.evaluate(() => {
      const b = document.createElement("button");
      b.id = "busy";
      b.style.cssText = "position:fixed;inset:auto 0 0 0;height:320px;z-index:1";
      document.body.append(b);
    });
    await page.clock.runFor(8_000);
    await expect(bubble(page)).toBeHidden();
    await page.evaluate(() => document.getElementById("busy")!.remove());
    await page.clock.runFor(2_000);
    await expect(bubble(page)).toBeVisible();
  });

  test("на телефоні зникає сама", async ({ page, isMobile }) => {
    test.skip(!isMobile, "лише для телефона");
    await visit(page);
    await page.clock.runFor(7_000);
    await expect(bubble(page)).toBeVisible();
    await page.clock.runFor(8_500);
    await expect(bubble(page)).toBeHidden();
  });
});
