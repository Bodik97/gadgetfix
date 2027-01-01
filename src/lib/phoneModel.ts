/** Модель, яку клієнт назвав у чаті: «13», «15про», «самсунг а54» */

export type FoundModel = {
  name: string;
  /** Названо повністю; «самсунг» без номера — ще ні */
  exact: boolean;
};

const IPHONE = /(?<![\p{L}])(?:i-?phone|[аи]йфон|афон|ойфон|іфон|ифон)\p{L}*/u;
const NUMBER = String.raw`(?<![\p{L}\p{N}])(1[1-7]|[6-9]|x[rs]?|х[рс]?|se|se ?[23]|[67]s)(?:\s*(e|е))?(?:\s*(pro|про|plus|плюс|\+|mini|міні|мини|air|ейр))?(?:\s*(max|макс))?(?![\p{L}\p{N}%])`;
/** «13 днів», «15 хвилин», «до 18:00», «10 грн» — число, але не модель */
const NOT_MODEL = String.raw`(?!\s*(?:год|хв|хвил|дн|ден|тиж|міс|рок|рік|грн|гр\b|грив|тис|числ|січ|лют|бер|квіт|трав|черв|лип|серп|вер|жовт|лист|груд|раз|см|мм|відс|[:.]\d))`;

const SUFFIX: Record<string, string> = {
  pro: "Pro", про: "Pro", plus: "Plus", плюс: "Plus", "+": "Plus", mini: "mini", міні: "mini", мини: "mini",
  air: "Air", ейр: "Air", max: "Max", макс: "Max",
};

const BRANDS: [RegExp, string][] = [
  [/(?:(?:samsung|самсунг)\p{L}*[\s-]+)?(?:galaxy|гелексі|галаксі|галакси)|(?:samsung|самсунг)\p{L}*/u, "Samsung"],
  [/(?:redmi|редмі|редми)\p{L}*/u, "Xiaomi Redmi"],
  [/(?:poco|поко)(?!\p{L})/u, "Xiaomi Poco"],
  [/(?:xiaomi|ксіомі|ксиоми|ксяомі|сяомі|сяоми|хіаомі)\p{L}*/u, "Xiaomi"],
  [/(?:huawei|хуавей|хуавэй)\p{L}*/u, "Huawei"],
  [/(?:honor|хонор)\p{L}*/u, "Honor"],
  [/(?:oppo|оппо)(?!\p{L})/u, "Oppo"],
  [/(?:realme|реалмі|ріалмі|реалми)(?!\p{L})/u, "Realme"],
  [/(?:motorola|моторол)\p{L}*/u, "Motorola"],
  [/(?:google )?pixel(?!\p{L})/u, "Google Pixel"],
  [/(?:oneplus|one plus|ванплас)(?!\p{L})/u, "OnePlus"],
  [/(?:nokia|нокіа|нокия|нокію|нокії)(?!\p{L})/u, "Nokia"],
  [/(?:tecno|техно)(?!\p{L})/u, "Tecno"],
  [/(?:infinix|інфінікс)(?!\p{L})/u, "Infinix"],
  [/(?:sony|соні)(?!\p{L})/u, "Sony"],
  [/(?:vivo|віво)(?!\p{L})/u, "Vivo"],
  [/(?:ipad|айпад)\p{L}*/u, "iPad"],
  [/(?:apple watch|епл воч|еппл воч|эпл воч|айвоч)\p{L}*/u, "Apple Watch"],
];

const TAIL = /^(?:\d{1,4}\p{L}{0,2}|[a-zа-яі]{1,2}\d{1,4}\p{L}{0,2}|note|нот|ноут|pro|про|plus|плюс|ultra|ультра|max|макс|mini|міні|air|ейр|аір|lite|лайт|fe|se|series|серія|серії|flip|фліп|fold|фолд)$/u;
const TAIL_NAMES: Record<string, string> = {
  ...SUFFIX, note: "Note", нот: "Note", ноут: "Note", ultra: "Ultra", ультра: "Ultra", lite: "Lite", лайт: "Lite", fe: "FE", se: "SE",
  аір: "Air", series: "Series", серія: "Series", серії: "Series", flip: "Flip", фліп: "Flip", fold: "Fold", фолд: "Fold",
};
const CYR: Record<string, string> = { а: "A", с: "S", м: "M", х: "X", т: "T", е: "E", в: "B" };

const code = (s: string) => s.replace(/[асмхтев]/g, (c) => CYR[c]).toUpperCase();

function iphone(m: RegExpMatchArray): string {
  const [, num, e, size, max] = m;
  const base = code(num).replace("Р", "R").replace(/^(X)S$/, "XS").replace(/^([67])S$/, "$1s");
  return ["iPhone", base + (e ? "e" : ""), size && SUFFIX[size], max && "Max"].filter(Boolean).join(" ");
}

/** `asked` — ми щойно спитали модель, тож і голе «13» чи «Nokia 3310» — відповідь */
export function findModel(text: string, asked = false): FoundModel | null {
  const t = text.toLowerCase().replace(/[’ʼ']/g, "");

  const brand = t.match(IPHONE);
  if (brand) {
    const after = t.slice(brand.index! + brand[0].length);
    const m = after.match(new RegExp(`^[\\s-]*${NUMBER}${NOT_MODEL}`, "u"));
    // «айфон13» — без пробілу
    return m ? { name: iphone(m), exact: true } : { name: "iPhone", exact: false };
  }

  for (const [re, name] of BRANDS) {
    const m = t.match(new RegExp(`(?<!\\p{L})(?:${re.source})`, "u"));
    if (!m) continue;
    const tail: string[] = [];
    for (const word of t.slice(m.index! + m[0].length).match(/^[\s-]*[\p{L}\p{N}]+|[\s-]+[\p{L}\p{N}]+/gu) ?? []) {
      const w = word.replace(/[\s-]/g, "");
      if (!TAIL.test(w) || tail.length === 4) break;
      tail.push(TAIL_NAMES[w] ?? code(w));
    }
    return { name: [name, ...tail].join(" "), exact: tail.length > 0 };
  }

  // «а54», «s23 ultra» — Samsung без назви
  const galaxy = t.match(/(?<![\p{L}\p{N}])([asmасм]\d{2,3})(?:\s*(ultra|ультра|plus|плюс|fe))?(?![\p{L}\p{N}])/u);
  if (galaxy) return { name: ["Samsung", code(galaxy[1]), galaxy[2] && TAIL_NAMES[galaxy[2]]].filter(Boolean).join(" "), exact: true };

  // «на 13», «15про», «13 про макс» — так кажуть про iPhone
  const bare = t.match(new RegExp(`${NUMBER}${NOT_MODEL}`, "u"));
  if (bare) {
    const sized = Boolean(bare[3] || bare[4]);
    // «запишіть на 12» — це вже про час
    const time = /запис|запиш|прийд|приїд|підїд/u.test(t);
    const afterNa = !time && /(?:^|\s)(?:на|для|мій|мого|мене)\s+$/u.test(t.slice(0, bare.index));
    const alone = t.trim() === bare[0].trim();
    if (sized || afterNa || alone || asked) return { name: iphone(bare), exact: true };
  }
  return null;
}
