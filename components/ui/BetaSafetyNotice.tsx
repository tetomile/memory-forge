import Link from "next/link";

export function BetaSafetyNotice() {
  return (
    <aside
      className="beta-safety-notice"
      aria-label="ベータ版に関する大切なお知らせ"
    >
      <p className="font-semibold">β版をご利用中です</p>
      <p className="mt-1">
        AI生成問題は必ず元PDFと照合してください。Memory Forgeは診断・処方・治療判断を代替しません。
      </p>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        <Link href="/terms">利用条件（βドラフト）</Link>
        <Link href="/privacy">プライバシー</Link>
        <Link href="/support">問い合わせ・不具合報告</Link>
      </p>
    </aside>
  );
}
