import Link from "next/link";
import { CourseStudyProfileOnboarding } from "@/components/course-profile/CourseStudyProfileOnboarding";
import { AppShell } from "@/components/layout/AppShell";

export default function SettingsPage() {
  return <AppShell eyebrow="Preferences" title="設定"><div className="space-y-6"><CourseStudyProfileOnboarding settings /><section className="panel p-5" aria-labelledby="data-support-title"><h2 id="data-support-title" className="text-lg font-semibold">データ削除とサポート</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">PDFは教材画面から削除できます。アカウント削除や不具合報告の手順はサポートページで確認できます。</p><div className="mt-4 flex flex-wrap gap-3"><Link className="button-secondary" href="/materials">教材を管理</Link><Link className="button-secondary" href="/support#account-deletion">削除・問い合わせ</Link></div></section></div></AppShell>;
}
