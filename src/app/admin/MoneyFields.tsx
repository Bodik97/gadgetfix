import { PAYMENT_LABEL } from "@/data/orderOptions";
import type { Lead } from "@/db/schema";
import styles from "./MoneyFields.module.css";

type Props = Pick<
  Lead,
  "id" | "price" | "partsCost" | "prepayment" | "prepaidAt" | "paidAt" | "paymentMethod" | "prepaymentMethod"
>;

const uah = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("uk-UA")} ₴`);
const method = (m: Lead["paymentMethod"]) => (m ? PAYMENT_LABEL[m].toLowerCase() : "не вказано");

/**
 * Гроші в Архіві — лише для перегляду. Змінювати їх в одному місці, у картці
 * заявки: до оплати — як зазвичай, після оплати — власник через «Виправити гроші».
 */
export default function MoneyFields({ id, price, partsCost, prepayment, prepaidAt, paidAt, paymentMethod, prepaymentMethod }: Props) {
  const received = prepaidAt ? (prepayment ?? 0) : 0;
  const rest = (price ?? 0) - received;
  const profit = (price ?? 0) - (partsCost ?? 0);

  return (
    <div className={styles.form}>
      <div className={styles.field}>
        <span className={styles.label}>Ціна клієнту</span>
        <output className={styles.rest}>{uah(price)}</output>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>Деталь</span>
        <output className={styles.rest}>{uah(partsCost)}</output>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>Передоплата</span>
        <output className={styles.rest}>
          {prepaidAt ? `${uah(prepayment)} · ${method(prepaymentMethod)}` : "—"}
        </output>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>{paidAt ? "Оплачено при видачі" : "При видачі"}</span>
        <output className={styles.rest}>
          {price === null ? "—" : `${uah(rest)}${paidAt ? ` · ${method(paymentMethod)}` : ""}`}
        </output>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>Прибуток</span>
        <output className={profit < 0 ? styles.profitBad : styles.profit}>
          {price === null && partsCost === null ? "—" : uah(profit)}
        </output>
      </div>

      <a href={`/admin/zayavky/${id}`} className={styles.edit}>
        Змінити — у картці заявки
      </a>
    </div>
  );
}
