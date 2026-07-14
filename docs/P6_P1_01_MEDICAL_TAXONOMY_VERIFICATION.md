# P6-P1-01 Medical Knowledge Taxonomy Verification

## Scope and completion contract

- **Goal:** generic Knowledge Item modelを維持したまま、医学コースへversionedな5軸分類を加え、確認・絞り込み・Sample Course・新規問題の処方選定へ安全に接続する。
- **User stories:** 医学生は日本語ラベルで分類を確認・修正でき、提案を確認/却下できる。複数軸で絞り込み、医学分類が今日の新規問題選定へ控えめに反映される。generic courseは従来動作を維持する。
- **Done:** `medical-v1`の63用語、owner-scoped assignments、医学限定の冪等backfill、13件Sample Course、UI/API/RPC/RLS、非習熟度summary、privacy-safe events、Fresh reset、2-user検証、全品質ゲートが成功すること。
- **Changed areas:** `features/medical-taxonomy/`、taxonomy API/server、Knowledge/問題詳細/Dashboard、Sample Course、Daily Prescription、Product Events、新Migration、tests、docs。新問題形式、LLM自動分類、Generation Router、外部医学DBは対象外。

## Environment

- Verification date: 2026-07-14 (Asia/Tokyo)
- Node.js: 24.14.0
- Supabase CLI: 2.109.1（project devDependency）
- Docker Desktop client/server: 29.6.1 / 29.6.1
- Taxonomy version: `medical-v1`
- Terms: discipline 8、organ system 20、knowledge kind 22、clinical task 8、exam relevance 5、合計63
- Migration: `20260714200000_phase6_medical_taxonomy.sql`

秘密情報、local key、password、PDF本文、source excerpt、回答はこの文書へ記録していない。

## Fresh migration and database verification

`supabase db reset`で既存12本と新Migrationを含む全13本をゼロから順に適用した。registry seed、enum、FK/check/index、RLS、trigger、owner RPC、summary RPC、Product Event enum/allowlistが作成された。既存Migrationは変更していない。

Docker Desktop再起動直後、RealtimeとVectorのhealth checkだけがunhealthyとなった。P6-P1-01はRealtime/Vectorを使用しないため、Supabase CLI公式の`start --ignore-health-check`でDB/Auth/REST/Storageを維持し、その後のFresh resetと実検証を成功させた。この2 serviceのhealth状態は本チケット外の既知環境問題である。

## Registry, backfill, and Sample Course

- authenticated userはactiveな63用語をselectできるが、insert/update/deleteできない。registry管理権限はservice roleだけに限定した。
- legacy categoryの`definition`と`mechanism`は明確な対応としてconfirmed、`cause`と`number`はsuggestedでbackfillする。その他は推測しない。
- backfillは`learning_mode = medicine`の呼出ユーザー所有項目だけを対象にし、1回目だけinsert、2回目は0件だった。generic courseと既存user/confirmed/rejected状態を変更しない。
- Sample Courseの13 Knowledge Itemすべてに、physiology、primary cardiovascular、item別knowledge kind、item別clinical task、CBT relevanceの5 assignmentを`sample_template` / confirmed / confidence 1で保存した。再実行は同じtermをupsertし、重複しない。

## RLS, RPC, and event verification

- ユーザーAは自分のassignmentをselect/add/replace/confirm/reject/deleteできる。ユーザーBはAの行を読めず、AのKnowledge Item IDやassignment IDをRPCへ渡しても失敗する。
- browserからのassignment直接mutationと`user_id`偽装はtable privilegeで拒否する。
- active primaryはdiscipline、organ system、knowledge kind、clinical taskでKnowledge Itemごとに1件。organ secondaryとexam relevance複数は追加できる。replaceを明示しないprimary重複はDB constraintで拒否した。
- inactive termをservice roleで一時設定し、owner RPCから利用できないことを確認後、同transaction外でactiveへ復元した。
- summary RPCはclassified/unclassified、organ system、knowledge kind、suggested pendingだけを返し、masteryを推定しない。foreign course IDは拒否した。
- taxonomy Product Eventはversion/dimension/code/source/status/filter countだけを許可する。content propertyとforeign entityは拒否され、event失敗後もassignment件数は不変だった。

## Prescription and UI boundary

Daily Prescriptionのdue/overdueとFSRS state/difficulty/stability/retrievability/dueAtは変更していない。医学コースの新規問題に限り、confirmedまたはsafe deterministic backfillを試験別priorityのtie-breakerとして使う。rejected、未確認generation suggestionは無視し、有効taxonomyがなければ既存categoryへfallbackする。generic courseは従来のcategory scoringを維持する。

Knowledge Item一覧は5軸、source、review statusを表示し、確認/却下、primary置換、organ secondary、exam relevance複数、削除、医学限定backfillを実行できる。同軸OR・異軸AND・unclassified filterを提供する。問題確認詳細は同じ分類を表示する。Dashboard summaryは分類数であり習熟度ではない。

## Automated and local tests

- Unit: 63-term/version contract、Zod、backfill mapping、effective status、AND/OR/unclassified filters、exam priority/fallback、Sample Course taxonomy、Product Event allowlist。
- Integration: SQL/TypeScript seed一致、13件Sample template、taxonomy-aware prescriptionとgeneric regression。
- Migration manifest/security: ordered Migration、registry immutable、assignment RPC-only、fixed search path、`auth.uid()`、medicine-only、anon grant不在。
- Local Supabase: `npm run verify:p6-p1-01:local`で2-user RLS/RPC、inactive term、primary制約、backfill 2回、13×5 Sample assignments、summary、event isolationを実測した。

## Final gate

2026-07-14に次を実行し、すべて成功した。

- `npm run typecheck`: success
- `npm run lint`: success
- `npm run test`: 44 files / 185 tests passed
- `npm run build`: success（`/api/medical-taxonomy`を含むproduction route build）
- `git diff --check`: success

ブラウザE2E runnerはrepositoryに存在しないため追加していない。UIの実ブラウザ操作は手動確認項目として残るが、API/RPC/DB境界は自動検証済みである。

**Final decision:** P6-P1-01は完了。次はP6-P1-02 Question-type Routerであり、本チケットでは未実装。
