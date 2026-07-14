import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageShell } from "@/components/ui/PublicPageShell";
import { PRODUCT } from "@/config/product";

export const metadata: Metadata = { title: "問い合わせ・不具合報告" };

export default function SupportPage() {
  const supportHref = PRODUCT.supportEmail
    ? `mailto:${PRODUCT.supportEmail}?subject=${encodeURIComponent("Memory Forge β: 問い合わせ")}`
    : null;

  return (
    <PublicPageShell title="問い合わせ・不具合報告">
      <div className="public-prose">
        <p>β版では、教材本文、回答、パスワード、APIキー、個人情報を問い合わせに貼り付けないでください。問題のURLやIDを共有する必要がある場合も、最小限の情報にしてください。</p>
        <h2>不具合・安全上の報告</h2>
        {supportHref ? (
          <p><a className="button-primary mt-2" href={supportHref}>メールで問い合わせる</a></p>
        ) : (
          <p role="status">このデプロイには問い合わせ先がまだ設定されていません。β利用者を招待する前に <code>NEXT_PUBLIC_SUPPORT_EMAIL</code> へ実際に受信できる窓口を設定してください。</p>
        )}
        <h2 id="account-deletion">PDF・アカウントデータの削除</h2>
        <ol>
          <li>PDFは<Link href="/materials">教材</Link>または<Link href="/upload">PDFを追加</Link>画面で削除します。Storageファイルと関連データを削除します。</li>
          <li>アカウント削除は、上記の窓口へ登録メールアドレスと「アカウント削除希望」のみを連絡してください。教材本文や認証情報は送らないでください。</li>
          <li>β運用者は、削除依頼を本人確認後に処理し、private Storageのユーザープレフィックスを確認してからAuthユーザーを削除します。</li>
        </ol>
        <p>セルフサービスのアカウント削除はβ期間の運用対象外です。削除完了の通知方法と保持期間は、β環境を準備する運用者が正式化してください。</p>
      </div>
    </PublicPageShell>
  );
}
