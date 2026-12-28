import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLeadsBySource, getMoney, getOutstanding, getRefusals, getWorkload } from "@/db/adminStats";
import { categoryLabel, getExpenses, getExpenseTotal } from "@/db/expenses";
import { currentTeam, isAdmin, isOwner } from "@/lib/admin";
import { averageCheck, percent, SOURCE_LABEL, sumByCategory, toBars, workloadRows, type Bar } from "@/lib/pidsumky";
import PeriodFilter from "../groshi/PeriodFilter";
import { resolveRange } from "../groshi/period";
import Tabs from "./Tabs";
import shared from "../page.module.css";
import money from "../groshi/page.module.css";
import panels from "../statystyka/page.module.css";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Підсумки — адміністрування",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const uah = (n: number) => `${n.toLocaleString("uk-UA")} ₴`;
const num = (n: number) => n.toLocaleString("uk-UA");

export default async function SummaryPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}) {
  if (!(await isAdmin())) redirect("/admin/vhid");
  // Підсумки — лише для власника
  if (!(await isOwner())) redirect("/admin");

  const params = await searchParams;
  const range = resolveRange(params);
  const { from, to } = range;

  const [team, chosen, spent, owed, spending, sources, refusals, workload] = await Promise.all([
    currentTeam(),
    getMoney(from, to),
    getExpenseTotal(from, to),
    getOutstanding(),
    getExpenses(from, to),
    getLeadsBySource(from, to),
    getRefusals(from, to),
    getWorkload(from, to),
  ]);

  const net = chosen.profit - spent;
  const average = averageCheck(chosen.revenue, chosen.jobs);

  const expenseBars = toBars(
    sumByCategory(spending).map((e) => ({ key: e.category, label: categoryLabel(e.category), value: e.total })),
  );

  const leadsTotal = sources.reduce((sum, s) => sum + s.leads, 0);
  const sourceBars = toBars(sources.map((s) => ({ key: s.source, label: SOURCE_LABEL[s.source], value: s.leads })));

  const refusedShare = percent(refusals.refused, refusals.created);
  const masters = workloadRows(workload, team?.names ?? {});

  return (
    <section className={shared.wrap}>
      <div className={shared.head}>
        <div>
          <div className="kicker">Аналітика</div>
          <h1 className={shared.title}>Підсумки</h1>
          <p className={shared.sectionNote}>
            Гроші — за датою оплати, як у касі. Заявки — за датою, коли їх створили.
          </p>
        </div>
      </div>

      <Tabs active="/admin/pidsumky" params={params} />

      <div className={money.tools}>
        <PeriodFilter key={`${range.fromDay}:${range.toDay}`} range={range} base="/admin/pidsumky" />
      </div>

      <div className={money.big}>
        <div className={money.bigItem}>
          <span className={money.bigLabel}>Виручка · {range.label.toLowerCase()}</span>
          <span className={money.bigValue}>{uah(chosen.revenue)}</span>
        </div>
        <div className={money.bigItem}>
          <span className={money.bigLabel}>Деталі</span>
          <span className={money.bigValue}>
            {chosen.cost > 0 ? "−" : ""}
            {uah(chosen.cost)}
          </span>
        </div>
        <div className={money.bigItem}>
          <span className={money.bigLabel}>Прибуток з робіт</span>
          <span className={money.bigValue}>{uah(chosen.profit)}</span>
        </div>
        <div className={money.bigItem}>
          <span className={money.bigLabel}>Витрати сервісу</span>
          <span className={money.bigValue}>
            {spent > 0 ? "−" : ""}
            {uah(spent)}
          </span>
        </div>
        <div className={money.bigItemAccent}>
          <span className={money.bigLabel}>Чистий результат</span>
          <span className={money.bigProfit}>{uah(net)}</span>
          <span className={money.sub}>прибуток мінус витрати</span>
        </div>
        <div className={money.bigItem}>
          <span className={money.bigLabel}>Середній чек</span>
          <span className={money.bigValue}>{average === null ? "—" : uah(average)}</span>
          <span className={money.sub}>
            {chosen.jobs > 0 ? `з ${num(chosen.jobs)} оплачених робіт` : "оплачених робіт ще немає"}
          </span>
        </div>
        <div className={money.bigItem}>
          <span className={money.bigLabel}>Борг клієнтів · зараз</span>
          <span className={money.bigValue}>{uah(owed.due)}</span>
          <span className={money.sub}>
            {owed.jobs > 0 ? `${num(owed.jobs)} з виставленою ціною не оплачено` : "усе оплачено"}
          </span>
        </div>
      </div>

      <div className={panels.grid}>
        <div className={panels.panel}>
          <h2 className={panels.h2}>Витрати за статтями</h2>
          {expenseBars.length === 0 ? (
            <p className={styles.emptyNote}>Витрат за цей період ще не записували.</p>
          ) : (
            <Bars rows={expenseBars} format={uah} />
          )}
        </div>

        <div className={panels.panel}>
          <h2 className={panels.h2}>Звідки заявки</h2>
          {sourceBars.length === 0 ? (
            <p className={styles.emptyNote}>За цей період заявок ще не було.</p>
          ) : (
            <>
              <Bars rows={sourceBars} format={(n) => `${num(n)} · ${percent(n, leadsTotal)}%`} />
              <p className={panels.note}>
                Тут видно, з якої сторінки сайту прийшла заявка. Звідки прийшла сама людина
                (Google, Instagram) — зʼявиться, коли нова заявка питатиме про це.
              </p>
            </>
          )}
        </div>

        <div className={panels.panel}>
          <h2 className={panels.h2}>Закрито без ремонту</h2>
          {refusals.created === 0 ? (
            <p className={styles.emptyNote}>За цей період заявок ще не було — нема з чого рахувати.</p>
          ) : (
            <>
              <div className={styles.figure}>
                <span className={styles.figureValue}>{num(refusals.refused)}</span>
                <span className={panels.muted}>
                  з {num(refusals.created)} заявок · {refusedShare}%
                </span>
              </div>
              <p className={panels.note}>
                Заявки, створені за цей період, від яких відмовились: клієнт передумав або
                ремонт не взяли. Причини відмов записуватимемо пізніше.
              </p>
            </>
          )}
        </div>

        <div className={panels.panel}>
          <h2 className={panels.h2}>Завантаження майстрів</h2>
          {masters.length === 0 ? (
            <p className={styles.emptyNote}>Зараз у роботі порожньо, і за цей період нічого не видано.</p>
          ) : (
            <table className={panels.table}>
              <thead>
                <tr>
                  <th scope="col">Майстер</th>
                  <th scope="col">у роботі</th>
                  <th scope="col">видано</th>
                  <th scope="col">на суму</th>
                </tr>
              </thead>
              <tbody>
                {masters.map((m) => (
                  <tr key={m.key}>
                    <th scope="row">{m.name}</th>
                    <td>{num(m.inWork)}</td>
                    <td>{num(m.issued)}</td>
                    <td>{uah(m.issuedSum)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}

/** Горизонтальні смужки: назва, смужка відносно найбільшого, число */
function Bars({ rows, format }: { rows: Bar[]; format: (n: number) => string }) {
  return (
    <div className={styles.bars}>
      {rows.map((r) => (
        <div key={r.key} className={styles.barRow}>
          <span>{r.label}</span>
          <span className={money.bar} aria-hidden="true">
            <span className={money.barFill} style={{ width: `${r.width}%` }} />
          </span>
          <span className={styles.barValue}>{format(r.value)}</span>
        </div>
      ))}
    </div>
  );
}
