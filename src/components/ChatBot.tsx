"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { bubble as bubbleText, greeting, hints } from "@/data/botScript";
import { site } from "@/data/site";
import BotAvatar from "./BotAvatar";
import styles from "./ChatBot.module.css";
import { useAuthState } from "./auth/authStore";
import { useBooking, useBookingOpen } from "./BookingModal";
import { consult, newTalk, type Line, type Talk } from "@/lib/consultant";
import { LIMITS, plainText } from "@/lib/validate";

/** Телефони в тексті Фікса — посиланнями */
const PHONE_RE = new RegExp(`(${site.phones.map((p) => p.label).join("|")})`);

function BotText({ text }: { text: string }) {
  return text.split(PHONE_RE).map((part, i) => {
    const phone = site.phones.find((p) => p.label === part);
    return phone ? (
      <a key={i} href={phone.href} className={styles.link}>
        {part}
      </a>
    ) : (
      part
    );
  });
}

/** Пауза перед відповіддю помічника — щоб репліка не вискакувала миттєво */
const TYPING_MS = 550;

/** Скільки секунд клієнт дивиться на «Записатись», перш ніж форма відкриється сама */
const AUTO_OPEN_S = 20;

/** Форма вже відкривалась або від неї відмовились — до кінця візиту сама не з'явиться */
const AUTO_DONE_KEY = "chat-auto-booking-done";

/** Скільки секунд клієнт дивиться на сторінку, перш ніж з'явиться хмаринка */
const BUBBLE_AFTER_S = 5;
/** На телефоні хмаринка зникає сама */
const BUBBLE_PHONE_MS = 8000;
/** Закрили хрестиком — тиждень не турбуємо */
const BUBBLE_REST_MS = 7 * 24 * 60 * 60 * 1000;
const BUBBLE_DONE_KEY = "chat-bubble-done";
const BUBBLE_CLOSED_KEY = "chat-bubble-closed";
const PHONE = "(max-width: 860px)";

/** Розмова — лише в цій вкладці браузера: переживає перехід і оновлення сторінки */
const SAVED_KEY = "chat-talk-v1";

/** Сховище буває вимкнене (приватний режим) — тоді просто не пам'ятаємо */
function read(storage: "localStorage" | "sessionStorage", key: string): string | null {
  try {
    return window[storage].getItem(key);
  } catch {
    return null;
  }
}
function write(storage: "localStorage" | "sessionStorage", key: string, value: string | null) {
  try {
    if (value === null) window[storage].removeItem(key);
    else window[storage].setItem(key, value);
  } catch {}
}

type Saved = { lines: Line[]; talk: Talk; offer: boolean };

/** Вкладка видима, вікно браузера активне, і сторінку не закриває інше вікно */
const isWatching = () => !document.hidden && document.hasFocus() && !document.querySelector("dialog[open]");

/** Чи хмаринка (до 300px, ліворуч від кнопки чату) не ляже на кнопку, поле чи заголовок */
function bubbleFits(launcher: HTMLElement): boolean {
  const box = launcher.getBoundingClientRect();
  const width = Math.min(300, box.left - 22);
  for (const x of [0, 0.25, 0.5, 0.75, 1]) {
    for (const y of [4, 28, 52, 84]) {
      const under = document.elementFromPoint(box.left - 10 - width * x, box.bottom - y);
      if (under?.closest("a, button, input, textarea, select, label, h1, h2, h3")) return false;
    }
  }
  return true;
}

/** Без сховища пам'ятаємо принаймні до перезавантаження */
let autoDone = false;
const isAutoDone = () => autoDone || read("sessionStorage", AUTO_DONE_KEY) !== null;
function markAutoDone() {
  autoDone = true;
  write("sessionStorage", AUTO_DONE_KEY, "1");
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

  const [bubble, setBubble] = useState(false);

  const launcherRef = useRef<HTMLButtonElement>(null);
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

  // Рахуємо лише секунди, коли на сторінку справді дивляться
  useEffect(() => {
    if (!canAutoOpen || isAutoDone()) return;
    let seconds = 0;
    const id = window.setInterval(() => {
      if (!isWatching()) return;
      seconds += 1;
      if (seconds < AUTO_OPEN_S) return;
      window.clearInterval(id);
      markAutoDone();
      openByTimer();
    }, 1000);
    return () => window.clearInterval(id);
  }, [canAutoOpen]);

  // Хмаринка: раз за візит, і лише якщо чат ще не відкривали
  useEffect(() => {
    if (open || hidden || bubble) return;
    const closed = Number(read("localStorage", BUBBLE_CLOSED_KEY));
    if (Date.now() - closed < BUBBLE_REST_MS) return;
    // Тиждень минув — позначку стираємо, як обіцяє сторінка «Персональні дані»
    write("localStorage", BUBBLE_CLOSED_KEY, null);
    if (read("sessionStorage", BUBBLE_DONE_KEY)) return;
    let seconds = 0;
    const id = window.setInterval(() => {
      if (!isWatching()) return;
      seconds += 1;
      if (seconds < BUBBLE_AFTER_S || !launcherRef.current) return;
      // Заповнюють форму або під хмаринкою щось потрібне — зачекаємо
      if (document.activeElement?.matches("input, textarea, select")) return;
      if (!bubbleFits(launcherRef.current)) return;
      window.clearInterval(id);
      write("sessionStorage", BUBBLE_DONE_KEY, "1");
      setBubble(true);
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, hidden, bubble]);

  // На телефоні місця мало: гортають далі або минуло кілька секунд — ховаємо
  useEffect(() => {
    if (!bubble || !window.matchMedia(PHONE).matches) return;
    const from = window.scrollY;
    const hide = () => setBubble(false);
    const onScroll = () => Math.abs(window.scrollY - from) > 40 && hide();
    const id = window.setTimeout(hide, BUBBLE_PHONE_MS);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("scroll", onScroll);
    };
  }, [bubble]);

  if (hidden) return null;

  const openChat = () => {
    setBubble(false);
    write("sessionStorage", BUBBLE_DONE_KEY, "1");
    // Після оновлення сторінки — продовжуємо ту саму розмову
    if (lines.length === 1) {
      try {
        const saved: Saved | null = JSON.parse(read("sessionStorage", SAVED_KEY) ?? "null");
        if (saved) {
          setLines(saved.lines);
          setTalk(saved.talk);
          setOffer(saved.offer);
        }
      } catch {}
    }
    setOpen(true);
  };

  const closeBubble = () => {
    setBubble(false);
    write("localStorage", BUBBLE_CLOSED_KEY, String(Date.now()));
  };

  /** Перейшли на сторінку: на телефоні чат закривав би її — згортаємо, розмова лишається */
  const onPage = () => {
    if (window.matchMedia(PHONE).matches) setOpen(false);
  };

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
      const next: Line[] = [
        ...history.slice(0, -1),
        { from: "me", text, secret: reply.secret },
        { from: "bot", text: reply.say, links: reply.links },
      ];
      setLines(next);
      setTalk(reply.talk);
      setOffer(reply.offer);
      setAutoOpen(reply.autoOpen);
      setTyping(false);
      const safe = next.map((l) => (l.secret ? { ...l, text: "•••" } : l));
      write("sessionStorage", SAVED_KEY, JSON.stringify({ lines: safe, talk: reply.talk, offer: reply.offer } satisfies Saved));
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
    write("sessionStorage", SAVED_KEY, null);
    setLines([{ from: "bot", text: greeting }]);
    setTalk(newTalk);
    setOffer(false);
    setAutoOpen(false);
    setTyping(false);
    setDraft("");
  };

  if (!open) {
    return (
      <div className={styles.dock}>
        <button ref={launcherRef} type="button" className={`${styles.launcher} accent-edge`} onClick={openChat} aria-label="Консультація" data-track="chat-open">
          <BotAvatar size={36} />
          <span className={styles.launcherLabel}>Консультація</span>
        </button>
        {bubble && (
          <div className={styles.bubble} role="status">
            <button type="button" className={styles.bubbleText} onClick={openChat} data-track="chat-bubble">
              {bubbleText}
            </button>
            <button type="button" className={styles.bubbleClose} onClick={closeBubble} aria-label="Закрити підказку">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12" />
                <path d="M18 6L6 18" />
              </svg>
            </button>
          </div>
        )}
      </div>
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
                {l.links && l.links.length > 0 && (
                  <div className={styles.pages}>
                    {l.links.map((p) =>
                      p.href.startsWith("/") ? (
                        <Link key={p.href} href={p.href} className={styles.page} onClick={onPage} data-track="chat-page">
                          {p.label} <span aria-hidden="true">→</span>
                        </Link>
                      ) : (
                        <a key={p.href} href={p.href} className={styles.page} data-track="chat-call">
                          {p.label}
                        </a>
                      ),
                    )}
                  </div>
                )}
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
            <button type="button" className={styles.chip} onClick={openForm} data-track="chat-book">
              Записатись
            </button>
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

        {/* Завжди під рукою — навіть коли Фікс не так зрозумів. На старті «Записатись» є серед підказок */}
        {lines.length > 1 && (
          <>
            <div className={styles.book}>
              <button type="button" className={`btn ${offer ? "btn-accent" : "btn-ghost"}`} onClick={openForm} data-track="chat-book">
                Записатись
              </button>
              <a href={site.phones[0].href} className="btn btn-ghost" data-track="chat-call">
                {site.phones[0].label}
              </a>
            </div>
            <button type="button" className={styles.restart} onClick={restart}>
              Почати спочатку
            </button>
          </>
        )}
      </div>
    </section>
  );
}
