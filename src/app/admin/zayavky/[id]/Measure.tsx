"use client";

import { useActionState, useRef, useState } from "react";
import type { LeadMeasurement, LeadPromise } from "@/db/schema";
import { delta, isBetter, MEASURE_FIELDS, type MeasureKind } from "@/lib/measure";
import { addPromise, removePromise, saveMeasurement } from "./measure-actions";
import styles from "./order.module.css";
import mstyles from "./measure.module.css";

type Field = (typeof MEASURE_FIELDS)[MeasureKind][number];

const TITLE: Record<MeasureKind, string> = { battery: "Батарея", charging: "Зарядка" };

/** Скільки показувати: 4.2 → «4.2», 78 → «78», порожнє → «» */
const show = (n: number | null | undefined) => (n == null ? "" : String(n));

/**
 * Заміри «до» і «після» ремонту. Зберігаються, коли майстер виходить з рядка;
 * різницю між «до» і «після» бачить одразу.
 */
export function Measurements({ id, rows }: { id: string; rows: LeadMeasurement[] }) {
  return (
    <div className={mstyles.stack}>
      <MeasureBlock id={id} kind="battery" rows={rows} />
      <MeasureBlock id={id} kind="charging" rows={rows} />
    </div>
  );
}

function MeasureBlock({ id, kind, rows }: { id: string; kind: MeasureKind; rows: LeadMeasurement[] }) {
  const before = rows.find((r) => r.kind === kind && r.phase === "before");
  const after = rows.find((r) => r.kind === kind && r.phase === "after");
  const fields = MEASURE_FIELDS[kind];
  // Живі значення в полях — щоб різниця рахувалась ще до збереження
  const [live, setLive] = useState<Record<string, string>>({});
  const val = (r: LeadMeasurement | undefined, phase: string, f: Field) => live[`${phase}.${f.key}`] ?? show(r?.[f.key]);
  const num = (s: string) => (s.trim() === "" || isNaN(Number(s.replace(",", "."))) ? null : Number(s.replace(",", ".")));

  return (
    <section aria-label={`Заміри: ${TITLE[kind].toLowerCase()}`}>
      <p className={styles.label}>
        {kind === "battery" ? "🔋" : "⚡"} {TITLE[kind]} <span className={styles.labelHint}>· до і після ремонту</span>
      </p>
      <div className={mstyles.table}>
        <span />
        <span className={mstyles.head}>До</span>
        <span className={mstyles.head}>Після</span>
        <span className={`${mstyles.head} ${mstyles.right}`}>Різниця</span>
        {fields.map((f) => {
          const d = delta(num(val(before, "before", f)), num(val(after, "after", f)));
          const better = d === null ? null : isBetter(f.key, d);
          return (
            <Row key={f.key} label={f.label}>
              <Cell id={id} kind={kind} phase="before" row={before} field={f} value={val(before, "before", f)} onLive={setLive} />
              <Cell id={id} kind={kind} phase="after" row={after} field={f} value={val(after, "after", f)} onLive={setLive} />
              <span className={`${mstyles.delta} ${better === true ? mstyles.up : better === false ? mstyles.down : ""}`}>
                {d === null ? "" : `${d > 0 ? "+" : ""}${d}`}
              </span>
            </Row>
          );
        })}
      </div>
      <Extra id={id} kind={kind} before={before} after={after} />
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className={mstyles.rowLabel}>{label}</span>
      {children}
    </>
  );
}

/** Одне поле: при виході з нього шлемо весь набір полів цієї фази */
function Cell({
  id,
  kind,
  phase,
  row,
  field,
  value,
  onLive,
}: {
  id: string;
  kind: MeasureKind;
  phase: "before" | "after";
  row: LeadMeasurement | undefined;
  field: Field;
  value: string;
  onLive: (fn: (prev: Record<string, string>) => Record<string, string>) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  async function save(current: string) {
    const f = new FormData();
    f.set("id", id);
    f.set("kind", kind);
    f.set("phase", phase);
    // Інші поля цієї фази беремо з бази, поточне — з поля
    for (const other of MEASURE_FIELDS[kind]) f.set(other.key, other.key === field.key ? current : show(row?.[other.key]));
    f.set("serial", row?.serial ?? "");
    f.set("tool", row?.tool ?? "");
    f.set("note", row?.note ?? "");
    setError(await saveMeasurement(f));
  }

  return (
    <span className={mstyles.cell}>
      <input
        ref={ref}
        className={`${styles.input} ${mstyles.num}`}
        inputMode="decimal"
        maxLength={7}
        value={value}
        placeholder="—"
        aria-label={`${field.label}, ${phase === "before" ? "до" : "після"}`}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onLive((p) => ({ ...p, [`${phase}.${field.key}`]: e.target.value }))}
        onBlur={(e) => {
          if (e.target.value !== show(row?.[field.key])) void save(e.target.value);
        }}
      />
      {error && (
        <span role="alert" className={styles.inlineError}>
          {error}
        </span>
      )}
    </span>
  );
}

/** Серійний номер (батарея) або чим міряли (зарядка), і нотатка до замірів */
function Extra({ id, kind, before, after }: { id: string; kind: MeasureKind; before?: LeadMeasurement; after?: LeadMeasurement }) {
  const [error, setError] = useState<string | null>(null);

  async function save(phase: "before" | "after", row: LeadMeasurement | undefined, patch: { serial?: string; tool?: string; note?: string }) {
    const f = new FormData();
    f.set("id", id);
    f.set("kind", kind);
    f.set("phase", phase);
    for (const other of MEASURE_FIELDS[kind]) f.set(other.key, show(row?.[other.key]));
    f.set("serial", patch.serial ?? row?.serial ?? "");
    f.set("tool", patch.tool ?? row?.tool ?? "");
    f.set("note", patch.note ?? row?.note ?? "");
    setError(await saveMeasurement(f));
  }

  // Серійний номер/інструмент і нотатку тримаємо на фазі «до»; вона створюється при першому записі
  const main = kind === "battery" ? "serial" : "tool";
  return (
    <div className={mstyles.extra}>
      <label className={styles.field}>
        <span className={styles.label}>{kind === "battery" ? "Серійний номер акумулятора" : "Чим міряли"}</span>
        <input
          className={styles.input}
          maxLength={80}
          defaultValue={before?.[main] ?? ""}
          placeholder={kind === "battery" ? "F8Y…" : "оригінальна 20 Вт, кабель USB-C, тестер"}
          onBlur={(e) => {
            if (e.target.value !== (before?.[main] ?? "")) void save("before", before, { [main]: e.target.value });
          }}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>
          Що знайшли за замірами <span className={styles.labelHint}>· клієнт не бачить</span>
        </span>
        <textarea
          className={styles.input}
          rows={2}
          maxLength={500}
          defaultValue={after?.note ?? before?.note ?? ""}
          placeholder={kind === "battery" ? "Ємність 78%, просідає під навантаженням" : "Не тягне швидку зарядку, 5 В 0,5 А"}
          onBlur={(e) => {
            const row = after ?? before;
            if (e.target.value !== (row?.note ?? "")) void save(after ? "after" : "before", row, { note: e.target.value });
          }}
        />
      </label>
      {error && (
        <p role="alert" className={styles.inlineError}>
          {error}
        </p>
      )}
    </div>
  );
}

const when = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" });

/** Журнал «що сказали клієнту»: ціна, терміни, гарантія, ризики — з датою і автором */
export function Promises({ id, promises, names }: { id: string; promises: LeadPromise[]; names: Record<string, string> }) {
  const form = useRef<HTMLFormElement>(null);
  const [error, action, pending] = useActionState(async (_: string | null, data: FormData) => {
    const res = await addPromise(data);
    if (res === null) form.current?.reset();
    return res;
  }, null);

  return (
    <div className={mstyles.stack}>
      <p className={styles.label}>
        🗣 Що сказали клієнту <span className={styles.labelHint}>· ціна, терміни, гарантія, ризики</span>
      </p>
      {promises.length === 0 && <p className={styles.labelHint}>Записів ще немає. Те, що пообіцяли, захистить у спірному випадку.</p>}
      {promises.map((p) => (
        <div key={p.id} className={styles.item}>
          <span className={styles.itemTitle}>
            {p.text}
            <span className={styles.labelHint}>
              {" "}
              · {when.format(p.createdAt)}
              {p.actor ? ` · ${names[p.actor] ?? "майстер"}` : ""}
            </span>
          </span>
          <form action={removePromise}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="promiseId" value={p.id} />
            <button type="submit" className={styles.iconBtn} aria-label="Прибрати запис">
              ×
            </button>
          </form>
        </div>
      ))}
      <form ref={form} action={action} className={styles.addItem}>
        <input type="hidden" name="id" value={id} />
        <textarea
          name="text"
          required
          rows={2}
          maxLength={500}
          className={styles.input}
          placeholder="Попередив, що Face ID може не запрацювати після падіння"
          aria-label="Що сказали клієнту"
        />
        <button type="submit" className={styles.softBtn} disabled={pending}>
          + Записати
        </button>
        {error && (
          <p role="alert" className={styles.inlineError}>
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
