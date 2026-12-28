import Link from "next/link";
import styles from "./page.module.css";

const TABS = [
  { href: "/admin/pidsumky", label: "Фінанси" },
  { href: "/admin/statystyka", label: "Сайт" },
] as const;

/**
 * Вкладки «Підсумків». «Сайт» — це стара сторінка статистики зі своєю
 * адресою; рядок вкладок на обох сторінках показує, що вони — одна група.
 * Обраний період переноситься між вкладками.
 */
export default function Tabs({
  active,
  params,
}: {
  active: (typeof TABS)[number]["href"];
  params: { period?: string; from?: string; to?: string };
}) {
  const query = new URLSearchParams();
  for (const key of ["period", "from", "to"] as const) {
    const v = params[key];
    if (v) query.set(key, v);
  }
  const suffix = query.size > 0 ? `?${query}` : "";

  return (
    <nav className={styles.tabs} aria-label="Підсумки">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={`${t.href}${suffix}`}
          className={t.href === active ? styles.tabOn : styles.tab}
          aria-current={t.href === active ? "page" : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
