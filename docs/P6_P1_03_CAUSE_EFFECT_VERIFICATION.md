# P6-P1-03 Cause/Effect Learning Objects verification

## 判定

検証日: 2026-07-14（Asia/Tokyo）

P6-P1-03は、実装、Fresh Migration、実Supabase両方向・2ユーザー認可、Storage、Grounding、Study/FSRS/Prescription、既存Phase 6回帰、typecheck、lint、test、buildの完了条件を満たした。

## 環境

- Node.js: `v24.14.0`
- Supabase CLI: `2.109.1`（project devDependency、`npx supabase`相当を使用）
- Docker Engine: `29.6.1`
- Database: Docker上のlocal Fresh Supabase
- AI: fake `LearningContentProvider`でstructured pipelineを検証。実OpenAI credentialによる生成は未検証。
- Browser E2E runner: repositoryに未導入のため未実施。UIはtypecheck/lint/buildと手動確認手順の対象。

秘密情報、テスト用パスワード、local key、PDF本文は本書へ記録していない。

## 実装・Migration

- `cause_effect` enum値、`force_cause_effect`、`cause-effect-v1`、`cause_to_effect | effect_to_cause`を追加した。
- 既存`learning_objects`へcause/effect/direction、schema version、`generation-provenance-v1`を追加し、部分行とAtomic/Clozeへの因果列混入をCHECKで拒否する。
- historical `question-router-v1` snapshotを維持し、新規`question-router-v2`と方向snapshotを許可した。
- 専用Grounding flags: `missing_cause_support`、`missing_effect_support`、`missing_causal_support`、`ambiguous_causal_direction`、`association_not_causation`、`multiple_causal_claims`。
- 新規Migration: `20260714220000_phase6_cause_effect_learning_objects.sql`。既存14 Migrationは変更していない。
- Cause/Effect固有列だけを編集した場合も、変更前のdirection/cause/effectを既存revisionへ保存し、Groundingを無効化する。
- 再生成は旧オブジェクトの生成情報を流用せず、実際のprovider/model/prompt versionを新候補へ保存する。

`npx supabase db reset`で15 Migrationをゼロから順番に適用し成功した。初回実ユーザー挿入でCHECK制約が非公開正規化関数を呼ぶ権限問題を検出し、今回の新規Migration内だけを組み込み正規化式へ修正した。再resetと再検証に成功した。

## Router・生成・Grounding

- confirmedまたは安全なdeterministic taxonomyは候補条件であり、因果の証明にはしない。
- source excerptに一つの明示的因果markerと方向がある場合だけ自動Cause/Effectを選ぶ。
- 因果欠落、方向曖昧、association/correlationのみ、複数因果ではAtomic Q&Aへfallbackする。
- generic courseは自動選択せず、同じ根拠条件を満たすmanual overrideだけを許す。
- provider出力はZod、完全なdocument/chunk/page/excerpt provenance、正規化完全包含のcause/effect、同じrelation window、direction/answer、target-only accepted answers、answer leak、一問一因果を検証する。
- 近似bigramは「前負荷」と「後負荷」の誤同一視を避けるためcause/effect支持には使わない。
- 生成候補は未承認で保存し、弱いGroundingは通常学習キューへ入れない。

## 実Supabase検証

`npm run verify:p6-p1-03:local`で以下を実測した。

検証ユーザーはlocal service roleで一時作成した後、anon clientから通常ログインしている。以降のDB/RPC/Storage操作は実ユーザーJWTで行い、service roleで認可検証を迂回していない。local keyと一時パスワードは保存・表示しない。

- cause → effect、effect → causeの両方向を作成・保存・再Grounding。
- ownerは自分のCause/Effect、route decision、signed URLへアクセス可能。
- A→B、B→Aのforeign Learning Object select/update、Grounding RPC、Study session追加、signed URLを拒否。
- owned Knowledge Itemへforeign document/chunk provenanceを混ぜたinsertを拒否。
- `approved && grounded` Cause/EffectをPrescriptionからStudy sessionへ追加。
- Good ratingでreview log、response time、review state、due/stability/difficulty/review count、Prescription completionを更新。
- foreign Product Eventを拒否し、generation/approval/Grounding/review状態が維持されることを確認。

## 既存回帰

最終Fresh schema上で次を再実行し、すべて成功した。

- `verify:p6-02:local`: Grounding、RLS、Storage ownership、grounded-only queue。
- `verify:p6-03:local`: Feedback RPC/RLS/metadata snapshot。
- `verify:p6-04:local`: Prescription cache/profile invalidation、Study/FSRS completion sync。
- `verify:p6-06:local`: Product Event privacy/RLS/idempotency/Activation/failure isolation。
- `verify:p6-07:local`: Sample Course冪等性、private Storage、13 grounded objects、5 recall、Activation/TTFV。
- `verify:p6-p1-01:local`: 63 taxonomy terms、medical-only backfill、Sample taxonomy、generic isolation、2-user認可。
- `verify:p6-p1-02:local`: historical router v1、Atomic/Cloze、route snapshot、2-user RLS/Storage/Grounding/event isolation。

連続verifier実行中にlocal Authの5分signup rate limitへ一度到達した。成功扱いにせず、Fresh reset後に各verifierを再実行して上記成功結果を得た。rate-limit設定は変更していない。

## 自動テスト

追加・更新した主な対象:

- versioned schema、direction、required fields、generation provenance。
- 両方向のanswer mapping、target-only accepted answers、answer leak、一問一因果。
- cause/effect/relation support、missing/ambiguous/association-only/multiple evidence。
- Router自動選択、manual generic条件、Atomic fallback、duplicate/protected object regression。
- fake provider → Zod → provenance → quality → unapproved persistence。
- Grounding flags、日本語label、approved-grounded Study/FSRS/Prescription。
- ordered Migration manifest、column privilege、private helper revoke、v1/v2 route compatibility。

最終結果:

- typecheck: success
- lint: success
- test: `47 files / 214 tests` success
- build: success（vinext 5 environments、全routes生成）
- `npx supabase db reset`: success（15 Migration）
- `npm run verify:p6-p1-03:local`: success

## 未実装・既知の制約

- 実OpenAI credential/modelへの生成呼出しは未検証。fake providerで交換可能interface、structured output、Zod、retry、persistenceを検証した。
- repositoryにbrowser E2E runnerがないため、実ブラウザのクリック自動化は未実施。
- 因果markerは保守的な日本語/英語規則で、暗黙的または複雑な正しい因果をAtomicへfallbackする可能性がある。blinded expert evaluation前に最適とは扱わない。
- Compare/Contrast、Sequence Recall、clinical case形式は未実装。

## 次のチケット

P6-P1-04 Compare/Contrast Learning Objects。Cause/Effectと同じversioned schema、explicit evidence、Grounding、approval、RLS、Study/FSRS境界を維持し、今回の機能へ混在実装しない。
