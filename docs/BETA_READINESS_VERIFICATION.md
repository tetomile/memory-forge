# Beta Readiness Verification (Local)

検証日: 2026-07-15
対象: ローカルDocker Supabaseと固定サンプル教材のみ。外部AI、β用環境、本番デプロイは使用していない。

## Environment

- Node.js: `v24.14.0`
- Supabase CLI: `2.109.1`（プロジェクトのdevDependency、`npx supabase`で実行）
- Docker Engine: `29.6.1`
- Browser: Playwright Chromium（Desktop Chrome と iPhone 13 viewport）

## Local Supabase

`npx supabase db reset` を実行し、17本の既存Migrationをゼロから順番に適用した。Migrationエラーはなかった。`supabase/seed.sql` がない旨のCLI警告は、seedを構成していないため想定どおりである。

ローカルE2E用の認証ユーザーは、テスト開始時にローカル環境へ一時作成する。認証情報はテスト結果ディレクトリ内の一時fixtureだけに保持し、終了時および失敗時の掃除で削除する。サービスロールキーはNode.js側のテストセットアップだけで利用し、ブラウザへ渡さない。所有者データの検査は、ログイン済みの公開クライアントとRLSを経由した。

## Browser E2E

`npm run test:e2e:local -- --project=desktop --reporter=line` と `--project=mobile` が成功した。

各viewportで次を確認した。

- ログインし、Sample Courseを作成する
- DashboardとDaily Prescriptionを表示し、Study Sessionを開始する
- 1問に回答し、Quality Feedbackと`Good` Ratingを保存する
- `review_log`、`review_state`、完了済みsession item、feedbackを確認する
- 別ユーザーが所有者のLearning Object詳細を表示できないことを確認する
- ログアウトしてトップページへ戻る
- 横スクロールがないことを確認する

Sample Courseの13件のLearning Objectは、所有者スコープで取得して確認した。Product Event RPCは`returns table`の一行配列を正しく検証するよう修正し、再実行時のローカル警告は解消した。

## β表示・関連導線

- 保護画面にβ版・元PDFとの照合・医療判断非代替の注意を表示する。
- `/privacy`、`/terms`、`/support` を用意する。法務レビュー前のβドラフトであることを明記する。
- SettingsとSupportにPDF削除およびアカウント削除の案内を置く。アカウント削除は本人確認後にStorageを含めて処理する運用手順であり、自己削除APIはこの検証対象外である。
- `NEXT_PUBLIC_SUPPORT_EMAIL` は`.env.example`で明示し、未設定時はSupportページでデプロイ設定が必要であることを表示する。

## Quality Gates

| Command | Result |
| --- | --- |
| `npx supabase db reset` | Pass — 17 migrations |
| `npm run test:e2e:local -- --project=desktop` | Pass — 1 test |
| `npm run test:e2e:local -- --project=mobile` | Pass — 1 test |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm run test` | Pass — 51 files, 240 tests |
| `npm run build` | Pass |
| `npm run benchmark:medical` | Pass — `medical-generation-benchmark-v1`, 24/24 |

## Not Verified in This Local Gate

- β用SupabaseプロジェクトへのMigration、Auth、Storage、RLS/RPCの実環境検証
- 実OpenAI credentialを使う生成・Grounding smoke test
- production deployment、実際の環境変数、書込み可能Git remoteへのpush
- PDFアップロード、実モデル生成、5 Recall ActivationのBrowser E2E

## Verdict

**Local Go**。今回対象のローカル最小フロー、品質ゲート、決定論的benchmarkは成功した。

β公開の最終判定は、上記のβ用Supabase・実OpenAI・production deployを別途検証するまで**Conditional Go**とする。
