import Image from "next/image";

/**
 * Обличчя помічника Фікса — одне на весь сайт. Щоб змінити картинку, замініть
 * файл або шлях тут. Тека /assets — бо лише її дозволено в next.config.ts.
 * Що це не людина, каже напис «Бот-помічник» у шапці чату.
 */
export default function BotAvatar({ size }: { size: number }) {
  return (
    <Image
      src="/assets/fix-avatar.png"
      width={size}
      height={size}
      alt=""
      style={{ flex: "none", borderRadius: "50%" }}
    />
  );
}
