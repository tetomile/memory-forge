import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageShell } from "@/components/ui/PublicPageShell";

export const metadata: Metadata = { title: "利用条件（βドラフト）" };

export default function TermsPage() {
  return (
    <PublicPageShell title="利用条件（βドラフト）">
      <div className="public-prose">
        <p>これは正式な法務確認前のβ向けドラフトです。β期間中は機能、仕様、提供範囲が変更・停止することがあります。</p>
        <h2>利用目的</h2>
        <p>Memory Forgeは、利用者が権利を持つ教材を、根拠を確認できる学習課題と復習計画へ整理するための学習支援サービスです。</p>
        <h2>重要な制限</h2>
        <p>AI生成問題は誤りや不完全さを含む場合があります。必ず元PDFと照合してください。本サービスは診断、処方、治療判断、緊急時の判断、その他の専門的判断を代替しません。</p>
        <h2>アップロード禁止事項</h2>
        <p>利用者は、権利を持たない教材、個人情報、患者情報、機微情報、違法な内容をアップロードしてはいけません。</p>
        <h2>フィードバックと停止</h2>
        <p>不具合や安全上の懸念は<Link href="/support">問い合わせ・不具合報告</Link>から連絡してください。β運用者は安全性または運用上の理由でアクセスを停止する場合があります。</p>
      </div>
    </PublicPageShell>
  );
}
