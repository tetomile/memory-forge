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

P6-00は`8c57a02`で完了。Docker上のlocal Supabaseをfresh resetし、5本のPhase 0–5 Migration、2ユーザーRLS/RPC/Storage、代表PDF A/B/C、FSRSの4 Ratingを実測した。詳細と未検証のproduction Supabase項目は[PHASE5_VERIFICATION.md](PHASE5_VERIFICATION.md)を正とする。Phase 6のschema変更はこの確認を代替しない。

## Phase 6 P0 — Trust and daily action closed-beta core

今後の正は[ROADMAP_V2.md](ROADMAP_V2.md)と[PHASE6_SPEC.md](PHASE6_SPEC.md)。実装順はP6-00 Phase 5品質確認、P6-01 course study profile、P6-02 grounding quality v1、P6-03 quality feedback、P6-04 daily learning prescription、P6-05 actionable dashboard、P6-06 privacy-safe product events、P6-07 minimal onboarding/sample courseとする。

### P6-01 — Course study profile（実装完了）

**Goal:** 医学生が教材ごとに試験、習熟度、試験日、利用可能時間を指定し、後続のdaily prescriptionが安全に参照できる状態にする。

**User stories:**

1. 学習者は、教材を選び、学習モード、試験種別、習熟度、試験日、1日の学習時間を3ステップで保存できる。
2. 学習者は、任意の目標と生成preferenceを設定画面で後から編集できる。
3. 学習者は、自分の教材プロファイルだけを読取・更新・削除できる。

**2026-07-13で完了したチケット内作業:**

- `course_study_profiles`（教材ごとに一意、version、onboarding completion、enum/check/index）と、既存courseからの未完了backfillを新規Migrationで追加。
- owner/course整合trigger、RLS 4 policy、`authenticated` table privilegeを追加。サービスロールとmutation RPCは使わない。
- Zod validation、プロフィール読取/更新API、3ステップonboarding、設定編集画面、P6-04へ渡すcontent-free planning adapterを追加。
- validation/date boundary/Migration manifestのUnit Test、lifecycle Integration Test、fresh reset、local 2-user cross-user read/update/delete/owner-forgery RLS実測を追加・実行。

**P6-04後続統合ゲート: 完了。** `daily_study_minutes`を秒budget、`exam_date`を必要新規数/plan status、`exam_type`を既存category重み、timezoneを処方日境界へ実使用した。profile versionの変更は処方snapshotを再生成する。

### P6-02 — Grounding Quality v1（実装完了）

**Goal:** Learning Objectの根拠品質を不透明なAI scoreへ委ねず、元PDFとの対応から決定論的に確認し、安全でない問題を通常学習から除外する。

**2026-07-13で完了したチケット内作業:**

- 新規Migrationでstatus/flag/timestamp/version、grounded queue index、owner認可済み`SECURITY DEFINER`再検証RPC、編集時の失効trigger、クライアントの品質列直接更新を拒否するcolumn privilegeを追加した。
- source document/chunk/page/excerpt、answer/accepted answers、answer leak、duplicate、validation、approvalをNFKC・文字n-gramを含む決定論的な規則で評価し、全flagと優先代表statusを保存する。
- generation、duplicate検出、承認操作後、編集後、手動操作から再検証を接続し、`approved && grounded`以外をrepository/RPC双方の学習キューから除外した。`weak_evidence`も安全側で除外する。
- 一覧・詳細・回答後で根拠PDF/ページ/抜粋、自然な日本語の品質状態・flag・最終検証日時、有限期限のsigned URLを表示し、詳細画面に再検証を追加した。
- Unit/Integration/Migration testと、fresh local Supabase上の2ユーザーRLS/RPC/Storage signed URL/grounded-only session実測を追加した。`npm run verify:p6-02:local`はkeyを保存せずにこの実測を再現する。

### P6-03 — Learning Object Quality Feedback（実装完了）

**Goal:** 学習者が問題詳細、確認・承認一覧、回答表示後から、FSRS ratingとは別に問題品質を1〜2タップで知らせられるようにする。

**2026-07-13で完了したチケット内作業:**

- 新Migrationで`learning_object_feedback`、10 feedback type、5 source context、任意コメント、session/log参照、分析用の最小snapshot、同一user/object/typeの一意制約、index、cascade/set-nullを追加した。PDF本文、根拠抜粋、問題/回答、学習者回答は保存しない。
- 同typeの再タップはatomic toggle解除とし、異なるtypeは併存する。コメントは別RPCで更新でき、delete API/RPCも提供する。方針はD-025に記録した。
- caller-scoped API、Zod、owner-only RLS、authenticated限定のsecurity-definer mutation RPCを接続した。RPCは`auth.uid()`、Learning Object、任意session/review-logの所有権を確認し、browser supplied metadataを採用しない。
- 一覧・詳細・回答表示後へ展開式UIを追加し、肯定/難易度/問題報告を分離した。送信済み表示、コメント、解除、失敗時の再試行を備え、Again/Hard/Good/Easyとは別目的であることを明示した。
- Unit/Integration/Migration test、fresh local reset、2ユーザーのcreate/read/update/delete/cross-user/forgery実測を追加した。`npm run verify:p6-03:local`で再現できる。feedbackはGroundingを自動変更せず、AIやuser contentを自動修正しない。

**後続事項:** P6-P1のprompt/provider/model version tracking後に正規versionとのsegmentを追加する。P6-04、P6-05 dashboard、P6-06 privacy-safe Product Eventは実装済みである。

### P6-04 — Daily Learning Prescription（実装完了）

**Goal:** `approved && grounded`だけを対象に、FSRSを変更せず、ユーザーの今日の時間内で完了可能な処方を提示する。

**2026-07-13で完了したチケット内作業:**

- `study_prescriptions` / `study_prescription_items`、owner-only RLS、direct mutation revoke、profile/version/objectを再検証するsecurity-definer save/start/delete RPC、session completion同期triggerを新Migrationに追加。
- overdue→当日due→残余newの決定論的な処方、reason code、日本語表示、deferred due、exam-aware status、type/ユーザー別安全見積り、近似7日forecast、profile/review/object input fingerprint cacheを追加。
- Dashboardの最小カードからcourse別の今日の処方取得、現在入力での再計算、処方限定session開始、選定理由・予測・穏やかなoverload選択肢を実データで接続。P6-05の本格dashboardは未実装。
- Unit/Integration/Migration test、fresh local reset、実2ユーザーRLS/RPC/forgery、処方→session→rating→完了同期を`npm run verify:p6-04:local`で検証した。

**P6-01統合ゲート:** 完了。**Phase 6 P0全体:** 未完了（P6-05〜P6-07が残る）。

### P6-05 — Actionable Dashboard（実装完了）

**Goal:** 学習者がホームを開いた時点で、根拠確認済みの実データから次の安全な操作を判断・実行できるようにする。

- caller-scoped dashboard summary API、Primary Action、複数active courseの決定論的な選択、P6-04処方の詳細と再計算/開始、7日forecast、chapter coverage、quality summary、recent sessionsを追加した。
- standard learning queueには引き続き`approved && grounded`のみを入れる。dashboardはgrounding/feedback/FSRSを直接変更せず、既存の認可済み画面・RPCへリンクする。
- chapterリンクはcourseとchapterを渡して既存FSRS queue/rankingでsessionを作る。P6-04の処方ロジック、P6-06 telemetryは再実装しない。P6-07 sample courseは未実装である。
- 新Migrationは不要。既存のcourse/status、review state due、session status、feedback、grounded queue indexを利用する。unit/integration testと手動検証は[P6_05_DASHBOARD_VERIFICATION.md](P6_05_DASHBOARD_VERIFICATION.md)に記録する。

**Phase 6 P0全体:** 未完了（P6-07が残る）。

### P6-06 — Privacy-safe Product Events（実装完了）

**Goal:** 個人情報・教材本文・回答を収集せず、Activation、TTFV、導線、処方、session、qualityをfirst-partyで計測する。

- `20260713180000_phase6_product_events.sql`にtyped event/version/source/route、専用entity参照、owner RLS/privilege、idempotency、180日retention、service-only purge、Activation/retention/WVRR/aggregate RPCを追加した。
- `features/product-events`のZod schema/metric functionsと`lib/product-events`のserver/client tracking boundaryを追加した。property allowlist外・自由文・URL・PII/credential/contentはrejectする。
- Dashboard、course/profile、PDF upload/process、Learning Object generation/approval/edit/rejection/grounding、prescription、session/review、feedbackの成功後へbest-effortで接続した。core actionはevent失敗で失敗しない。
- Unit/Integration test、fresh local reset、`npm run verify:p6-06:local`のtwo-user RLS/RPC/foreign entity/privacy/idempotency/activation検証を実行する。記録は[P6_06_PRODUCT_EVENTS_VERIFICATION.md](P6_06_PRODUCT_EVENTS_VERIFICATION.md)。

**Phase 6 P0全体:** 未完了（P6-07のみ残る）。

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

### P6-07 — Activation onboarding and safe sample course（実装完了）

- Activation Status/domain tablesを正としてtwo-path `/onboarding`、dismiss/resume、Dashboard下部の再開導線を追加した。
- `20260713190000_phase6_activation_onboarding.sql`でUX-only state、owner-isolated/versioned sample reservation、RLS/RPC、typed Product Eventsを追加。サンプルは個別Course/Document/page chunk/Knowledge Item/approved grounded Learning Object/private PDF copyを作り、重複しない。
- Fresh reset、two-user RLS/RPC/Storage、13 grounded objects、5 FSRS recall、Activation/TTFV、event-failure isolationを`npm run verify:p6-07:local`で検証。詳細は[P6_07_ONBOARDING_VERIFICATION.md](P6_07_ONBOARDING_VERIFICATION.md)。

**Phase 6 P0全体: 完了。**

### P6-P1-01 — Medical Knowledge Taxonomy（実装完了）

- `medical-v1`の5軸63用語registry、owner assignment、RLS/RPC、医学限定backfill、13件Sample Course分類を新Migrationで追加。
- Knowledge Item一覧の5軸表示/編集/filter、問題詳細表示、Dashboardの非習熟度summaryを実データへ接続。
- 医学コースの新規問題だけにconfirmed/safe deterministic taxonomyをexam-aware tie-breakerとして使用。FSRSとgeneric courseは維持。
- Fresh reset、実2-user RLS/RPC、inactive term、primary制約、Product Event isolation、Unit/Integration/Migration testを完了。詳細は[P6_P1_01_MEDICAL_TAXONOMY_VERIFICATION.md](P6_P1_01_MEDICAL_TAXONOMY_VERIFICATION.md)。

**次:** P6-P1-02 Question-type Router。Cause/EffectやCompare/Contrastの新問題形式自体はまだ実装しない。

### P6-P1-02 — Question-type Router（実装完了、検証記録あり）

- `question-router-v1`の決定論的Atomic/Cloze選択、理由、confirmed/safe deterministic taxonomy優先、legacy/generic fallback、1回限りoverrideを追加。
- owner-only route snapshot、工程別status、duplicate protection、別candidateによる明示再生成、既存provider/Zod/Grounding/未承認保存へ接続。
- Knowledge Item UI、privacy-safe Product Events、Unit/Integration/Fresh Supabase 2-user verifierを追加。結果は[P6_P1_02_QUESTION_ROUTER_VERIFICATION.md](P6_P1_02_QUESTION_ROUTER_VERIFICATION.md)。

**次:** P6-P1-03 Cause/Effect Learning Objects。P6-P1-02では未実装future typeを追加していない。

### P6-P1-03 — Cause/Effect Learning Objects（実装完了、検証記録あり）

- 既存Learning Objectへ`cause_effect`、`cause-effect-v1`、両方向、cause/effect、server由来generation provenanceを新Migrationで追加。
- `question-router-v2`はconfirmed/safe taxonomyと明示的な単一因果根拠を併用し、不足・曖昧・相関のみ・複数関係をAtomicへfallbackする。
- provider structured output、Zod、provenance、因果品質、Grounding、未承認保存、明示再生成、UI、Study/Feedback/FSRS/Prescription/metricsを既存経路へ接続。
- Fresh reset、実Supabase両方向・2-user RLS/RPC/Storage・Grounding・Study/FSRS/Prescription・event isolation、Unit/Integrationと全品質ゲートを[P6_P1_03_CAUSE_EFFECT_VERIFICATION.md](P6_P1_03_CAUSE_EFFECT_VERIFICATION.md)へ記録する。

**次:** P6-P1-04 Compare/Contrast Learning Objects。Sequence Recallとcase形式は引き続き未実装。

### P6-P1-04 — Compare/Contrast Learning Objects（実装完了、検証記録あり）

- 既存Learning Objectへ`compare_contrast`、`compare-contrast-v1`、3 modes、2対象、2〜4共通軸、構造化similarity/difference、server由来provenanceを新Migrationで追加。
- `question-router-v3`はtaxonomyと明示的な2対象/共通軸/差異を併用し、不足・軸不一致・差異不足・generic自動選択をAtomicへfallbackする。
- provider structured output、Zod、provenance、comparison品質、Grounding、未承認保存、編集/再検証、明示再生成、UI、Study/Feedback/FSRS/Prescription/Dashboard/metricsを既存経路へ接続。
- Fresh reset、3 modes、実Supabase 2-user RLS/RPC/Storage、Study/FSRS/Prescription/Feedback/metrics、P1-01〜03/P6-06/P6-07回帰、全品質ゲートを[P6_P1_04_COMPARE_CONTRAST_VERIFICATION.md](P6_P1_04_COMPARE_CONTRAST_VERIFICATION.md)へ記録する。

**次:** P6-P1-05 Prompt/model version tracking。Sequence Recallとcase形式は未実装。

### P6-P1-05 — Minimal Generation Version Tracking＋Medical Regression Benchmark（実装完了、検証記録あり）

- 新Migrationで既存`learning_objects.generation_provenance`のv1読み取り互換を維持したまま、4形式の`generation-provenance-v2` JSON snapshotと保存後不変triggerを追加。新しいtable/column、generation run基盤、管理画面、外部API測定は追加していない。
- Prompt registryは`atomic-qa-v1`、`cloze-v1`、`cause-effect-v1`、`compare-contrast-v1`をコードで一元管理し、provider/model、template hash、router/taxonomy/schema/Grounding version、generation statusをserver生成経路で保存する。再生成は従来どおり別candidateであり、approved/userEdited/review済みobjectを自動上書きしない。
- 問題詳細へ最小の折り畳み生成情報を追加し、Prompt本文や教材本文、回答、credentialを表示・複製しない。
- `medical-generation-benchmark-v1`の24件のオリジナル教材ケースをfake providerで決定論的に実行する。Atomic/Cloze/Cause→Effect/Effect→Cause/3 Compare mode、因果・比較fallback、answer leak、source不足、duplicate、generic mode、9領域を対象に、Router/fallback/schema/Groundingの集計とcase failure codeを確認する。
- Fresh reset、`npm run benchmark:medical`、P1-01〜04の主要回帰、typecheck/lint/test/buildの結果は[P6_P1_05_VERSIONING_BENCHMARK_VERIFICATION.md](P6_P1_05_VERSIONING_BENCHMARK_VERIFICATION.md)を正とする。実OpenAI credentialとBrowser E2Eは対象外である。

**Phase 6 P1全体: 完了。** P6-P2へ自動着手しない。
