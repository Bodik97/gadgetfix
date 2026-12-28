import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLastClosedShift, getOpenShift, getShiftCash, getShiftHistory } from "@/db/kasa";
import { adminDirectory, currentAdmin } from "@/lib/admin";
import { CloseShift, OpenShift } from "./ShiftForms";
import styles from "./zmina.module.css";
import money from "../groshi/page.module.css";
import shared from "../page.module.css";

export const metadata: Metadata = {
  title: "Зміна — адміністрування",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const uah = (n: number) => `${n.toLocaleString("uk-UA")} ₴`;
const when = new Intl.DateTimeFormat("uk-UA", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Kyiv",
});

/**
 * Зміна каси. Майстер відкриває й закриває свою зміну і рахує касу наосліп:
 * очікувану суму й різницю сервер йому не надсилає — їх бачить лише власник.
 */
export default async function ShiftPage() {
  const me = await currentAdmin();
  if (!me) redirect("/admin/vhid");
  const owner = me.role === "owner";
  const names = Object.fromEntries(adminDirectory().map((a) => [a.email, a.name]));
  const name = (email: string | null) => (email ? (names[email] ?? email) : "—");

  const [open, last] = await Promise.all([getOpenShift(), getLastClosedShift()]);
  // Цифри рахуємо лише для власника — майстру вони навіть не потрапляють у сторінку
  const [cash, history] = owner
    ? await Promise.all([open ? getShiftCash(open, new Date()) : null, getShiftHistory(30)])
    : [null, []];

  const mine = open?.master === me.email;

  return (
    <section className={shared.wrap}>
      <div className={shared.head}>
        <div>
          <h1 className={shared.title}>Зміна</h1>
          <p className={shared.sectionNote}>
            Каса одна на всіх. Відкрили зміну — прийняли гроші — наприкінці порахували готівку й закрили.
          </p>
        </div>
      </div>

      <div className={styles.card}>
        {open ? (
          <>
            <p className={styles.status}>
              Зміна відкрита з {when.format(open.openedAt)} · веде {mine ? "ви" : name(open.master)}
            </p>
            {mine || owner ? (
              <>
                {!mine && <p className={styles.muted}>Зміну веде {name(open.master)}. Ви можете закрити її як власник.</p>}
                <CloseShift id={open.id} />
              </>
            ) : (
              <p className={styles.muted}>Закрити її може {name(open.master)} або власник.</p>
            )}
          </>
        ) : (
          <>
            <p className={styles.status}>Зміну не відкрито.</p>
            {last && <p className={styles.muted}>Остання закрита {when.format(last.closedAt!)} · {name(last.closedBy)}</p>}
            {!last && !owner ? (
              <p className={styles.muted}>Першу зміну відкриває власник — він вписує, скільки готівки в касі.</p>
            ) : (
              <OpenShift first={!last} />
            )}
          </>
        )}
      </div>

      {owner && open && cash && (
        <>
          <h2 className={money.h2}>Готівка зараз · лише власник</h2>
          <div className={styles.card}>
            <ul className={styles.lines}>
              <li className={styles.line}>
                <span>Розмін на початок</span>
                <span>{uah(cash.opening)}</span>
              </li>
              <li className={styles.line}>
                <span>Готівкою від клієнтів з {when.format(cash.from)}</span>
                <span>+{uah(cash.cashIn)}</span>
              </li>
              <li className={styles.line}>
                <span>Витрати готівкою</span>
                <span>−{uah(cash.cashSpent)}</span>
              </li>
              <li className={styles.lineTotal}>
                <span>Має бути в касі</span>
                <span>{uah(cash.expected)}</span>
              </li>
            </ul>
            {cash.unknownCount > 0 && (
              <p className={styles.muted}>
                Ще {cash.unknownCount} {cash.unknownCount === 1 ? "витрата" : "витрати"} без способу оплати на {uah(cash.unknownSpent)} —
                не віднімаємо. Якщо платили готівкою, «має бути» менше на цю суму.
              </p>
            )}
            <p className={styles.muted}>«Забрали з каси» віднімається при закритті.</p>
          </div>
        </>
      )}

      {owner && (
        <>
          <h2 className={money.h2}>Закриті зміни</h2>
          {history.length === 0 ? (
            <div className={shared.empty}>Ще жодної закритої зміни.</div>
          ) : (
            <div className={money.table}>
              {history.map((s) => {
                const diff = (s.countedCash ?? 0) - (s.expectedCash ?? 0);
                return (
                  <div key={s.id} className={money.row}>
                    <span className={money.month}>
                      {when.format(s.openedAt)} – {when.format(s.closedAt!)}
                    </span>
                    <span className={money.cell}>
                      <span className={money.cellLabel}>вів · закрив</span>
                      {name(s.master)} · {name(s.closedBy)}
                    </span>
                    <span className={money.cell}>
                      <span className={money.cellLabel}>розмін</span>
                      {uah(s.openingCash)}
                    </span>
                    <span className={money.cell}>
                      <span className={money.cellLabel}>забрали</span>
                      {uah(s.collected)}
                    </span>
                    <span className={money.cell}>
                      <span className={money.cellLabel}>мало бути</span>
                      {uah(s.expectedCash ?? 0)}
                    </span>
                    <span className={money.cell}>
                      <span className={money.cellLabel}>порахували</span>
                      {uah(s.countedCash ?? 0)}
                    </span>
                    <span className={money.cellStrong}>
                      <span className={money.cellLabel}>різниця</span>
                      <span className={diff === 0 ? styles.diffOk : styles.diffBad}>
                        {diff > 0 ? "+" : ""}
                        {uah(diff)}
                      </span>
                    </span>
                    {s.note && <span className={styles.muted}>{s.note}</span>}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
