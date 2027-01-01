import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Помічник на сайті: «Записатись» і форма, що відкривається сама через 20 секунд.
 * /api/lead перехоплено — справжніх заявок тест не створює.
 */
// Годинник прокручуємо разом з анімаціями сторінки — на повільній машині це довго
test.describe.configure({ timeout: 60_000 });

const chat = (page: Page) => page.getByRole("region", { name: "Консультація" });
const form = (page: Page) => page.getByRole("dialog", { name: /Залиште номер/ });
const bookButton = (page: Page) => chat(page).getByRole("button", { name: "Записатись" });

async function openChat(page: Page) {
  await page.getByRole("button", { name: "Консультація" }).click();
}

/** Написати Фіксу й дочекатись відповіді (вона з'являється за 550 мс) */
async function write(page: Page, text: string) {
  await chat(page).getByLabel("Повідомлення").fill(text);
  await chat(page).getByRole("button", { name: "Надіслати" }).click();
  await page.clock.runFor(600);
  await expect(chat(page).getByLabel("Фікс друкує")).toBeHidden();
}

/** Розмова до запрошення записатись — звідси йде відлік 20 секунд */
async function toBooking(page: Page) {
  await openChat(page);
  await write(page, "розбив екран на 13");
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/lead", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }),
  );
  await page.clock.install();
  await page.goto("/", { waitUntil: "networkidle" });
  await page.clock.pauseAt(Date.now() + 60_000);
});

test("підказки є лише на старті, натиснута стає повідомленням", async ({ page }) => {
  await openChat(page);
  await expect(chat(page).getByText(/Я Фікс, цифровий помічник/)).toBeVisible();
  await expect(chat(page).getByText(/Бот-помічник/)).toBeVisible();
  await chat(page).getByRole("button", { name: "Не заряджається" }).click();
  await page.clock.runFor(600);
  await expect(chat(page).getByText(/модел/)).toBeVisible();
  await expect(chat(page).getByRole("button", { name: "Розбитий екран" })).toBeHidden();
});

test("Фікс — на кнопці чату, у шапці, біля повідомлень і коли друкує", async ({ page }) => {
  const loaded = async (icon: Locator) => {
    await expect(icon).toHaveAttribute("src", /fix-avatar/);
    await expect.poll(() => icon.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  };
  const launcher = page.getByRole("button", { name: "Консультація" });
  await loaded(launcher.locator("img"));
  await expect(launcher.locator("svg")).toHaveCount(0);

  await openChat(page);
  const icons = chat(page).locator("img");
  await expect(icons).toHaveCount(2); // шапка й привітання

  await chat(page).getByRole("button", { name: "Розбитий екран" }).click();
  await expect(chat(page).getByLabel("Фікс друкує")).toBeVisible();
  await expect(icons).toHaveCount(3);
  await page.clock.runFor(600);
  await expect(chat(page).getByLabel("Фікс друкує")).toBeHidden();
  await expect(icons).toHaveCount(3);
  for (const icon of await icons.all()) await loaded(icon);
});

test("форма: модель із чату видно, її можна виправити, і в заявку йде виправлена", async ({ page }) => {
  await toBooking(page);
  await bookButton(page).click();
  await expect(form(page).getByLabel("Модель")).toHaveValue("iPhone 13");
  await expect(form(page).getByLabel("Що сталося")).toHaveValue("Заміна екрана");
  await expect(form(page).getByLabel("Що трапилось")).toHaveValue("розбив екран на 13");

  await form(page).getByLabel("Модель").fill("iPhone 13 Pro");
  await form(page).getByLabel("Ім'я").fill("Тест");
  await form(page).getByLabel("Телефон").fill("0733150238");
  const sent = page.waitForRequest("**/api/lead");
  await form(page).getByRole("button", { name: "Записатись" }).click();
  expect((await sent).postDataJSON()).toMatchObject({
    service: "Заміна екрана",
    model: "iPhone 13 Pro",
    problem: "Через помічника на сайті: розбив екран на 13",
  });
});

test("«Записатись» доступна завжди: до розмови, після скарги й коли Фікс не зрозумів", async ({ page }) => {
  await openChat(page);
  await expect(bookButton(page)).toBeVisible();
  await write(page, "чому так дорого, шахраї");
  await expect(bookButton(page)).toBeVisible();
  await write(page, "абракадабра");
  await bookButton(page).click();
  await expect(form(page)).toBeVisible();
});

test("відмова й небезпека — форма сама не відкривається", async ({ page }) => {
  await toBooking(page);
  await write(page, "не треба записувати");
  await page.clock.runFor(25_000);
  await expect(form(page)).toBeHidden();

  await write(page, "телефон упав у воду");
  await expect(chat(page).getByText(/⚠️/)).toBeVisible();
  await page.clock.runFor(25_000);
  await expect(form(page)).toBeHidden();
});

test("поки клієнт пише, відлік стоїть і починається заново", async ({ page }) => {
  await toBooking(page);
  await page.clock.runFor(15_000);
  await chat(page).getByLabel("Повідомлення").fill("а ще");
  await page.clock.runFor(25_000);
  await expect(form(page)).toBeHidden();

  await chat(page).getByLabel("Повідомлення").fill("");
  await page.clock.runFor(15_000);
  await expect(form(page)).toBeHidden();
  await page.clock.runFor(6_000);
  await expect(form(page)).toBeVisible();
});

test("сторінка цін і телефон у відповіді — посилання", async ({ page }) => {
  await openChat(page);
  await write(page, "скільки коштує екран");
  await expect(chat(page).getByRole("link", { name: "Послуги й ціни" })).toHaveAttribute("href", "/poslugy");
});

test("через 20 секунд відкривається сама — один раз, і після хрестика кнопка з телефоном лишаються", async ({ page }) => {
  await toBooking(page);
  await page.clock.runFor(18_000);
  await expect(form(page)).toBeHidden();
  await page.clock.runFor(2_500);
  await expect(form(page)).toBeVisible();

  await form(page).getByRole("button", { name: "Закрити" }).click();
  await expect(form(page)).toBeHidden();
  await expect(bookButton(page)).toBeVisible();
  await expect(chat(page).getByRole("link", { name: "063 116 43 77", exact: true })).toBeVisible();

  await page.clock.runFor(25_000);
  await expect(form(page)).toBeHidden();
});

test("форму вже відкривали — після оновлення сторінки сама не з'являється", async ({ page }) => {
  await toBooking(page);
  await bookButton(page).click();
  await expect(form(page)).toBeVisible();

  await page.reload({ waitUntil: "networkidle" });
  await toBooking(page);
  await page.clock.runFor(25_000);
  await expect(form(page)).toBeHidden();
});

test("неактивна вкладка: відлік стоїть, а після повернення йде далі", async ({ page }) => {
  await toBooking(page);
  await page.clock.runFor(10_000);

  await page.evaluate(() => Object.defineProperty(document, "hidden", { value: true, configurable: true }));
  await page.clock.runFor(25_000);
  await expect(form(page)).toBeHidden();

  await page.evaluate(() => Object.defineProperty(document, "hidden", { value: false, configurable: true }));
  await page.clock.runFor(8_000);
  await expect(form(page)).toBeHidden();
  await page.clock.runFor(2_500);
  await expect(form(page)).toBeVisible();
});

test("Esc закриває лише форму, чат лишається", async ({ page }) => {
  await toBooking(page);
  await bookButton(page).click();
  await expect(form(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form(page)).toBeHidden();
  await expect(bookButton(page)).toBeVisible();
});

test("закрив чат — форма сама не з'являється", async ({ page }) => {
  await toBooking(page);
  await chat(page).getByRole("button", { name: "Закрити" }).click();
  await page.clock.runFor(25_000);
  await expect(form(page)).toBeHidden();
});

test("«Почати спочатку» скасовує відлік", async ({ page }) => {
  await toBooking(page);
  await page.clock.runFor(10_000);
  await chat(page).getByRole("button", { name: "Почати спочатку" }).click();
  await page.clock.runFor(25_000);
  await expect(form(page)).toBeHidden();
});
