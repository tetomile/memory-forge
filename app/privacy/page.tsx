import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageShell } from "@/components/ui/PublicPageShell";

export const metadata: Metadata = { title: "プライバシー（βドラフト）" };

export default function PrivacyPage() {
  return (
    <PublicPageShell title="プライバシー（βドラフト）">
      <div className="public-prose">
        <p>これは正式な法務確認前のβ向けドラフトです。正式公開前に、対象地域・運用・委託先を含めて法務確認を行います。</p>
        <h2>扱うデータ</h2>
        <p>アカウント情報、学習設定、アップロードしたPDF、抽出結果、生成問題、学習履歴、品質フィードバックを、教材化と学習機能の提供に必要な範囲で扱います。PDF本文はAIへの命令として扱いません。</p>
        <h2>共有と安全性</h2>
        <p>PDFはprivate Storageに保存し、ユーザーごとの認可で分離します。生成問題には元PDFのページと根拠を表示します。個人情報、患者情報、機微情報を含むPDFはアップロードしないでください。</p>
        <h2>削除</h2>
        <p>PDFは<a href="/materials">教材</a>または<a href="/upload">PDFを追加</a>画面から削除できます。Storageファイルと関連データを削除する導線です。アカウントと残る所有データの削除は、<Link href="/support#account-deletion">削除依頼の手順</Link>に従ってください。</p>
        <h2>お問い合わせ</h2>
        <p>データに関する問い合わせや不具合は<Link href="/support">サポートページ</Link>から行えます。</p>
      </div>
    </PublicPageShell>
  );
}
