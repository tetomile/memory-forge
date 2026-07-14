# P6-P1-02 Question-type Router verification

検証日: 2026-07-14

## Scope

- `question-router-v1`: Atomic Q&A / Clozeの決定論的選択、理由、taxonomy/profile snapshot、fallback、manual override
- duplicate制御: reuse/skip/alternative/explicit regeneration、approved/user-edited/user-confirmed/reviewed保護
- 既存LearningContentProvider、Zod、provenance、Grounding、未承認candidate、user approvalへの接続
- owner-scoped `question_route_decisions`、2-user RLS/RPC/Storage、privacy-safe Product Events
- Sample Course、Generic Course、Daily Prescription、FSRSの回帰

## Safety policy

confirmed assignmentを最優先し、suggestedのうち`deterministic_backfill`だけを安全な既存category mappingとして利用する。その他のsuggestedは無視して確認要否を立て、rejectedは常に無効とする。PDF本文は教材データであって命令ではない。exam typeは形式判断の補助理由だけに使用し、内容を追加しない。

Cause/Effect、Compare/Contrast、Sequence Recall、clinical caseは未実装である。これらが適切なtaxonomyではAtomic Q&Aへ縮退し、`unsupported_future_type`を保存・表示する。

## Persistence and authorization

Migration: `20260714210000_phase6_question_type_router.sql`。判断は生成前に保存し、`previewed / generation_started / generation_completed / generation_failed / grounding_failed / duplicate_skipped`を区別する。RLSは`auth.uid()`、course ownership、Knowledge Item ownershipをすべて要求する。サービスロールはアプリ経路で使用しない。

## Automated verification

- Unit: router version、Atomic/Cloze、優先順位、suggested/rejected、legacy/generic fallback、preference/exam補助、future type、reason順序、duplicate保護、event allowlist
- Integration: routed typeのprovider/Zod/未承認保存、snapshot/RLS/API/Grounding契約、Sample/Generic regression
- Local Supabase: `npm run verify:p6-p1-02:local`で2ユーザー双方向のdecision/LO/taxonomy RPC/Grounding RPC/Storage signed URL/Product Event failure isolationを検証する

## Final result

- Node.js: 24.14.0
- Supabase CLI: 2.109.1
- Docker Engine: 29.6.1
- Fresh Migration: `npx supabase db reset`相当を実行し、初期schemaから`20260714210000_phase6_question_type_router.sql`まで全14 Migrationが成功
- P6-P1-02 local verifier: 成功。owner snapshot、2ユーザー双方向RLS、foreign ID偽装、taxonomy/Grounding RPC、Learning Object、private Storage signed URL、Product Event failure isolationを確認
- Regression local verifier: P6-P1-01 medical taxonomy、P6-04 Daily Prescription/FSRS、P6-07 Sample Course/Activationが成功
- typecheck: 成功
- lint: 成功
- test: 46 files / 201 tests 成功
- build: 成功（`/api/learning-objects/route`を含むproduction build）
- `git diff --check`: 成功

未検証: Browser E2E runnerは既存方針どおり導入していないため、UIの実ブラウザ自動操作はmanual check対象。実OpenAI credentialを使う外部provider呼び出しは行わず、交換可能fake providerでAtomic/Clozeのstructured generation接続を自動検証した。Cause/Effect、Compare/Contrast、Sequence Recall、clinical caseは意図的に未実装。

判定: 上記の完了条件と品質ゲートを満たしたため、P6-P1-02は完了。次はP6-P1-03 Cause/Effect Learning Objects。
