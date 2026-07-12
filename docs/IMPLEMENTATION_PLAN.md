# Implementation plan

## Phase 0 — design

Repository audit、技術選定、本文書群、data/security/AI/FSRS設計。完了。

## Phase 1 — foundation

UI/auth/env/migration/RLS/storage/test/build。実装済み。実Supabase integration validationのみ環境設定後に実施。

## Phase 2 — PDF processing

実装済み。認証済み実環境での2ユーザーStorage/RLS検証のみ、Supabase認証情報の設定後に実施する。

1. courseを作成し、PDFごとに`{uid}/{course}/{document}/...`へupload。
2. security-invoker RPCでdocument/jobを同一transaction登録し、サーバー側でファイルと権限を再検証。
3. `unpdf` adapterで物理ページごとのtextとpage countを抽出。空ページもpage chunkとして保持。
4. text densityからOCR必要を判定し、`needs_review`として表示。Phase 2ではOCR自体を実行しない。
5. persisted job progress、error、failed stepからのretry、Storageを含む削除をUIへ接続。
6. unit/integration testでは実PDFを生成し、uploadからextract/persist/retry/OCR判定を検証。

## Phase 3 — grounded Knowledge Items

実装済み。実OpenAI/Supabase環境での生成品質評価と2ユーザーRLS integrationのみ環境設定後に実施する。

1. document_chunksをページ・chunk provenance付きの最大約12,000文字batchへ分割。
2. 交換可能な`LearningContentProvider`からstrict Structured Outputsを取得し、Zodと実本文で検証。
3. 章・見出し・テーマ・概念、parent、前提・関連join、confidence・importance・difficulty・categoryを段階保存。
4. batch checkpointにより完了範囲を再利用し、失敗batchだけ再試行。ユーザー確認・編集済みbatchは置換しない。
5. embeddingなしの正規化・文字ngram・根拠類似と数値／極性信号で重複・矛盾候補を作成。
6. 一覧、章・テーマfilter、PDF名・ページ・抜粋、確認・非公開・論理削除、進捗をUI/APIへ接続。

## Phase 4 — grounded Learning Objects

実装済み。Atomic Q&A/Cloze、交換可能provider、品質検証、編集履歴、承認・非公開・削除、再生成候補、userEdited保護を実装した。

## Phase 5 — FSRS review

実装済み。`ts-fsrs` adapter、回答判定と修正、review logs/states、transactional/idempotent RPC、学習session、今日・新規・復習・教材・5/10分mode、中断再開、結果、dashboard due/7日forecast、Unit/Integration/Migration security testを実装した。実Supabaseでの2ユーザーRLS実測のみ環境設定後に実施する。

## Historical Phase 6–7 outline

Deprecated: [ROADMAP_V2.md](ROADMAP_V2.md)および[PHASE6_SPEC.md](PHASE6_SPEC.md)により置き換えられました。

- Phase 6: 時間、正答、初回、Again、章別、7日forecast。
- Phase 7: RLS integration、unit/integration/E2E、mobile/accessibility、failure recovery、production runbook。

## Phase 5 Completion — Memory loop reliability

ローカル実装・品質ゲートは完了済み（`c78f237`、typecheck/lint/test/build、84 tests）。残るexit gateは、fresh Supabase migration、実環境のcross-tenant RLS/RPC test、代表PDF 3件のupload → approve → study → schedule手動確認である。Phase 6のschema変更はこの確認を代替しない。

## Phase 6 P0 — Trust and daily action closed-beta core

今後の正は[ROADMAP_V2.md](ROADMAP_V2.md)と[PHASE6_SPEC.md](PHASE6_SPEC.md)。実装順はP6-00 Phase 5品質確認、P6-01 course study profile、P6-02 grounding quality v1、P6-03 quality feedback、P6-04 daily learning prescription、P6-05 actionable dashboard、P6-06 privacy-safe product events、P6-07 minimal onboarding/sample courseとする。現時点でPhase 6機能は未実装。

## Phase 6 P1 — Medical generation quality

medical knowledge taxonomy、question-type router、cause/effect、compare/contrast、prompt/model version、owner-created contentによるblinded evaluation set、"Why now?"表示を扱う。P0のactivation・trustを先に検証する。

## Phase 6 P2 — Planning and quality refinement

sequence recall、missed-day plan rebalancing、batch approval UX、feedbackによるgrounding calibration、admin-only quality dashboard、medical preset refinementを扱う。

## Phase 7 — Medical depth and measurable learning

医学試験profile、case/differential/next-test/initial-management/contraindication/numeric-thresholdのquestion type、human-reviewed benchmark、chapter coverage、confidence calibrationを扱う。外部の医学助言やpublic medical deck marketplaceは対象外とする。

## Phase 8 — Closed beta to reliable product

PWA、可能な範囲のoffline review、mobile操作性、background status、strict opt-in reminder、accessibility、performance budget、observability、recovery、export/delete、copyright/PHI warnings、support workflowを扱う。

## Phase 9 — Monetization and growth

generation quota/cost control、pricing experiment、payment、usage/cost dashboard、招待・campus experiment、privacy-safe progress sharing、pricing interviewを扱う。収益化はretentionとunit economicsの確認後に開始する。

## Phase 10 — Expansion

医学でのrepeat usage、willingness to pay、repeatable acquisition channelをentry gateとして、薬学・看護、資格試験、大学科目、institutional pilotへprofile systemを通じて拡張する。
