"use client";

import { useActionState } from "react";
import FormError from "@/components/FormError";
import { closeShift, openShift } from "./actions";
import styles from "./zmina.module.css";

/** Відкрити зміну: один дотик. Лише першу — з розміном, і її відкриває власник */
export function OpenShift({ first }: { first: boolean }) {
  const [error, act, pending] = useActionState(openShift, null);
  return (
    <form action={act} className={styles.form}>
      {first && (
        <label className={styles.field}>
          <span className={styles.label}>Розмін — скільки готівки в касі зараз, ₴</span>
          <input name="opening" className="field" inputMode="numeric" pattern="[0-9 ]*" placeholder="0" required />
        </label>
      )}
      <FormError>{error}</FormError>
      <button type="submit" className={`btn btn-accent btn-lg ${styles.big}`} disabled={pending}>
        {pending ? "Відкриваємо…" : "Відкрити зміну"}
      </button>
    </form>
  );
}

/** Закрити зміну: обовʼязкове лише «Скільки готівки в касі» */
export function CloseShift({ id }: { id: string }) {
  const [error, act, pending] = useActionState(closeShift, null);
  return (
    <form action={act} className={styles.form}>
      <input type="hidden" name="id" value={id} />
      <label className={styles.field}>
        <span className={styles.label}>Забрали з каси, ₴ · якщо забирали</span>
        <input name="collected" className="field" inputMode="numeric" pattern="[0-9 ]*" placeholder="0" />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>Скільки готівки лишилось у касі, ₴ · обовʼязково</span>
        <input name="counted" className="field" inputMode="numeric" pattern="[0-9 ]*" required />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>Коментар · наприклад, що купили за готівку</span>
        <textarea name="note" className="field" rows={2} maxLength={500} />
      </label>
      <FormError>{error}</FormError>
      <button type="submit" className={`btn btn-accent btn-lg ${styles.big}`} disabled={pending}>
        {pending ? "Закриваємо…" : "Закрити зміну"}
      </button>
    </form>
  );
}
