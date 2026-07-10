import { KeyRound } from "lucide-react";

export function SetupNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className="setup-notice" role="status">
      <KeyRound size={17} aria-hidden="true" />
      <div>
        <p className="font-semibold">Supabaseの接続待ち</p>
        {!compact && (
          <p>
            `.env.local` を設定すると、登録・ログインとユーザーデータ保護が有効になります。
          </p>
        )}
      </div>
    </div>
  );
}
