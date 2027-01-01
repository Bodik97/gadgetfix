import { services } from "./services";
import { site } from "./site";

/**
 * Куди Фікс може провести клієнта. Лише справжні сторінки й розділи: кожну
 * адресу звіряє e2e/chat-navigation.spec.ts. Окремих сторінок контактів і
 * гарантії на сайті немає — тож для контактів тут дзвінок і Viber.
 */
export type PageLink = { label: string; href: string };

export const pages = {
  prices: { label: "Ціни на ремонт", href: "/poslugy#tsiny" },
  services: { label: "Усі послуги", href: "/poslugy" },
  mail: { label: "Ремонт поштою", href: "/poshtoyu" },
  parcel: { label: "Де моя посилка", href: "/poshtoyu#track" },
  status: { label: "Перевірити статус", href: "/#status" },
  faq: { label: "Часті питання", href: "/#faq" },
  iphone: { label: "Моделі iPhone", href: "/modeli" },
  ipad: { label: "Моделі iPad", href: "/planshety" },
  watch: { label: "Моделі Apple Watch", href: "/godynnyky" },
  android: { label: "Ремонт Android", href: "/android" },
} satisfies Record<string, PageLink>;

export const contacts: PageLink[] = [
  { label: "Подзвонити", href: site.phones[0].href },
  { label: site.messengers[0].label, href: site.messengers[0].href },
];

/** Сторінка послуги за її назвою; `part` — розділ на ній */
export function servicePage(title: string, part = ""): PageLink | null {
  const service = services.find((s) => s.title === title);
  return service ? { label: part ? "Що входить у ціну" : service.title, href: `/poslugy/${service.slug}${part}` } : null;
}

const plain = (name: string) => name.toLowerCase().replace("series ", "");

/** Сторінка названої моделі, а коли такої в каталозі немає — розділ її пристроїв */
export async function devicePage(model: string): Promise<PageLink | null> {
  if (!model) return null;
  // Каталог потрібен лише тут — вантажимо, коли клієнт справді спитав
  const { allModels } = await import("./catalog");
  const exact = allModels.find((m) => plain(m.name) === plain(model));
  if (exact) return { label: `Ціни на ${exact.name}`, href: `/modeli/${exact.slug}` };
  if (model.startsWith("iPhone")) return pages.iphone;
  if (model.startsWith("iPad")) return pages.ipad;
  if (model.startsWith("Apple Watch")) return pages.watch;
  return pages.android;
}
