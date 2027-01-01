"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { greeting, hints } from "@/data/botScript";
import { site } from "@/data/site";
import BotAvatar from "./BotAvatar";
import styles from "./ChatBot.module.css";
import { useAuthState } from "./auth/authStore";
import { useBooking, useBookingOpen } from "./BookingModal";
import { consult, newTalk, type Line, type Talk } from "@/lib/consultant";
import { LIMITS, plainText } from "@/lib/validate";

/** Сторінки й телефони, які Фікс згадує в тексті, — посиланнями */
const LINKS: Record<string, { href: string; label: string }> = {
  "/poslugy": { href: "/poslugy", label: "Послуги й ціни" },
  "/poshtoyu": { href: "/poshtoyu", label: "Ремонт поштою" },
  ...Object.fromEntries(site.phones.map((p) => [p.label, p])),
};
const LINK_RE = new RegExp(`(${Object.keys(LINKS).join("|")})`);

function BotText({ text }: { text: string }) {
  return text.split(LINK_RE).map((part, i) =>
    LINKS[part] ? (
      <Link key={i} href={LINKS[part].href} className={styles.link}>
        {LINKS[part].label}
      </Link>
    ) : (
      part
    ),
  );
}

/** Пауза перед відповіддю помічника — щоб репліка не вискакувала миттєво */
const TYPING_MS = 550;

/** Скільки секунд клієнт дивиться на «Записатись», перш ніж форма відкриється сама */
const AUTO_OPEN_S = 20;

/** Форма вже відкривалась або від неї відмовились — до кінця візиту сама не з'явиться */
const AUTO_DONE_KEY = "chat-auto-booking-done";

/** Сховище буває вимкнене (приватний режим) — тоді пам'ятаємо лише до перезавантаження */
let autoDone = false;
function isAutoDone(): boolean {
  try {
    return autoDone || sessionStorage.getItem(AUTO_DONE_KEY) !== null;
  } catch {
    return autoDone;
  }
}
function markAutoDone() {
  autoDone = true;
  try {
    sessionStorage.setItem(AUTO_DONE_KEY, "1");
  } catch {}
}

/** Тут помічник зайвий: в адмінці й на сторінках клієнта є справжній чат */
const HIDDEN_ON = ["/admin", "/kabinet", "/moi-remonty", "/moi-znyzhky", "/profil", "/vhid"];

export default function ChatBot() {
  const pathname = usePathname();
  const hidden = HIDDEN_ON.some((p) => pathname.startsWith(p));
  const openBooking = useBooking();
  const bookingOpen = useBookingOpen();
  const { isLoaded, isSignedIn } = useAuthState();

  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([{ from: "bot", text: greeting }]);
  const [talk, setTalk] = useState<Talk>(newTalk);
  // Фікс радить записатись — кнопка яскрава; натиснути її можна будь-коли
  const [offer, setOffer] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");

  const listRef = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  /** Номер розмови: відповідь, що надійшла після «Почати спочатку», відкидаємо */
  const run = useRef(0);

  // Нова репліка має бути видно без прокрутки вручну
  useEffect(() => {
    // На старті — з початку: інакше на малому екрані підказки витіснили б привітання
    if (listRef.current && lines.length > 1) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [lines, typing]);

  /** Закрили чат, коли вже пропонували запис, — це відмова, формою не наздоганяємо */
  const close = () => {
    if (autoOpen) markAutoDone();
    setOpen(false);
  };

  // Esc закриває вікно — як будь-яке спливне вікно. Коли поверх відкрита форма
  // запису, Esc стосується її, а чат із кнопкою лишається
  const onEscape = useEffectEvent(close);
  useEffect(() => {
    if (!open || bookingOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onEscape();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, bookingOpen]);

  const openForm = () => {
    openBooking({ ...talk.booking, editModel: true, note: "Через помічника на сайті" });
  };
  const openByTimer = useEffectEvent(openForm);

  // Форму вже бачили — байдуже, з якої кнопки: вдруге сама не відкриється
  useEffect(() => {
    if (bookingOpen) markAutoDone();
  }, [bookingOpen]);

  // Хто увійшов, записується в кабінеті: раптовий перехід туди збив би з пантелику
  // Клієнт пише — не перебиваємо: відлік почнеться заново, коли поле порожнє
  const canAutoOpen =
    autoOpen && open && !hidden && !typing && draft === "" && !bookingOpen && isLoaded && !isSignedIn;

  // Рахуємо лише секунди, коли на сторінку справді дивляться: вкладка видима,
  // вікно браузера активне й сторінку не закриває інше вікно (напр. вхід)
  useEffect(() => {
    if (!canAutoOpen || isAutoDone()) return;
    let seconds = 0;
    const id = window.setInterval(() => {
      if (document.hidden || !document.hasFocus() || document.querySelector("dialog[open]")) return;
      seconds += 1;
      if (seconds < AUTO_OPEN_S) return;
      window.clearInterval(id);
      markAutoDone();
      openByTimer();
    }, 1000);
    return () => window.clearInterval(id);
  }, [canAutoOpen]);

  if (hidden) return null;

  const send = async (text: string) => {
    const history: Line[] = [...lines, { from: "me", text }];
    setLines(history);
    setDraft("");
    setTyping(true);
    setAutoOpen(false);

    const current = run.current;
    const reply = await consult(talk, text, history);
    if (current !== run.current) return;

    timer.current = window.setTimeout(() => {
      setLines([...history, { from: "bot", text: reply.say }]);
      setTalk(reply.talk);
      setOffer(reply.offer);
      setAutoOpen(reply.autoOpen);
      setTyping(false);
    }, TYPING_MS);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text && !typing) send(text);
  };

  const restart = () => {
    run.current += 1;
    clearTimeout(timer.current);
    setLines([{ from: "bot", text: greeting }]);
    setTalk(newTalk);
    setOffer(false);
    setAutoOpen(false);
    setTyping(false);
    setDraft("");
  };

  if (!open) {
    return (
      <button type="button" className={`${styles.launcher} accent-edge`} onClick={() => setOpen(true)} aria-label="Консультація" data-track="chat-open">
        <BotAvatar size={36} />
        <span className={styles.launcherLabel}>Консультація</span>
      </button>
    );
  }

  return (
    <section className={styles.panel} aria-label="Консультація">
      <header className={styles.head}>
        <div className={styles.who}>
          <BotAvatar size={42} />
          <div>
            <div className={styles.title}>Фікс</div>
            {/* Чесно кажемо, що це не людина */}
            <div className={styles.subtitle}>Бот-помічник · майстер передзвонить</div>
          </div>
        </div>

        <div className={styles.headActions}>
          <a href={site.phones[0].href} className={styles.iconBtn} aria-label={`Подзвонити: ${site.phones[0].label}`}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
            </svg>
          </a>
          <button type="button" className={styles.iconBtn} onClick={close} aria-label="Закрити">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12" />
            <path d="M18 6L6 18" />
          </svg>
          </button>
        </div>
      </header>

      <div className={styles.list} ref={listRef} role="log">
        {lines.map((l, i) =>
          l.from === "me" ? (
            <div key={i} className={styles.me}>
              {l.text}
            </div>
          ) : (
            <div key={i} className={styles.botRow}>
              <BotAvatar size={30} />
              <div className={styles.bot}>
                <BotText text={l.text} />
              </div>
            </div>
          ),
        )}

        {typing && (
          <div className={styles.botRow}>
            <BotAvatar size={30} />
            <div className={styles.typing} aria-label="Фікс друкує">
              <span />
              <span />
              <span />
            </div>
          </div>
        )}

        {lines.length === 1 && (
          <div className={styles.chips}>
            {hints.map((h) => (
              <button key={h} type="button" className={styles.chip} onClick={() => send(h)}>
                {h}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={styles.foot}>
        <form className={styles.inline} onSubmit={submit}>
          <label htmlFor="bot-draft" className="visually-hidden">
            Повідомлення
          </label>
          <input
            id="bot-draft"
            className="field"
            type="text"
            autoComplete="off"
            enterKeyHint="send"
            placeholder="Напишіть, що сталося"
            value={draft}
            onChange={(e) => setDraft(plainText(e.target.value, LIMITS.problem))}
          />
          <button type="submit" className={styles.send} disabled={typing || !draft.trim()} aria-label="Надіслати">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5" />
              <path d="M5 12l7-7 7 7" />
            </svg>
          </button>
        </form>

        {/* Завжди під рукою — навіть коли Фікс не так зрозумів */}
        <div className={styles.book}>
          <button type="button" className={`btn ${offer ? "btn-accent" : "btn-ghost"}`} onClick={openForm} data-track="chat-book">
            Записатись
          </button>
          <a href={site.phones[0].href} className="btn btn-ghost" data-track="chat-call">
            {site.phones[0].label}
          </a>
        </div>

        {lines.length > 1 && (
          <button type="button" className={styles.restart} onClick={restart}>
            Почати спочатку
          </button>
        )}
      </div>
    </section>
  );
}
