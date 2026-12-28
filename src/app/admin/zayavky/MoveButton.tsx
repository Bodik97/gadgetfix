"use client";

import Link from "next/link";
import { useActionState } from "react";
import { moveStage } from "./actions";

/**
 * Кнопка переходу на дошці й в «Огляді». Перевіряє сервер — тим самим кодом,
 * що й картка. Чогось бракує (фото, підпис) — пояснення й посилання в заявку.
 */
export default function MoveButton({
  id,
  to,
  label,
  ariaLabel,
  href,
  className,
  errorClassName,
}: {
  id: string;
  to: string;
  label: string;
  ariaLabel?: string;
  /** Адреса заявки — туди йти, якщо чогось бракує */
  href: string;
  className: string;
  errorClassName: string;
}) {
  const [problem, act, pending] = useActionState(moveStage, null);
  return (
    <>
      <form action={act}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="to" value={to} />
        <button type="submit" className={className} aria-label={ariaLabel} disabled={pending}>
          {label}
        </button>
      </form>
      {problem && (
        <p role="alert" className={errorClassName}>
          {problem.replace(/\.$/, "")}. <Link href={href}>Відкрити замовлення →</Link>
        </p>
      )}
    </>
  );
}
