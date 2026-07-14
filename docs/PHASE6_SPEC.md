# Phase 6 Specification

## Goal

Validate two hypotheses:

1. Users trust and approve generated learning objects when evidence is transparent.
2. Users return when the app gives a realistic daily prescription.

## P0 tickets

### P6-00 Complete Phase 5 quality gate

**User story:** As a learner, I can study approved questions and trust that my next review is scheduled correctly.

The local code gate is complete. Before any Phase 6 schema, apply the migration to a fresh Supabase instance, run live two-user RLS/RPC tests, add any missing E2E coverage, and manually verify representative upload → approve → study → review cycles.

**Done when:** typecheck, lint, tests, build pass; all four FSRS ratings update due dates; fresh migration and cross-tenant tests pass.

**Size:** M

---

### P6-01 Course study profile

**User story:** As a medical student, I can tell the app what exam I am preparing for and how much time I have each day.

Fields: `learning_mode`, `exam_type`, `learner_level`, `exam_date`, `daily_study_minutes`, `goal`, and `generation_preference`.

Exam types: `cbt`, `japanese_national_exam`, `in_school_exam`, `usmle`, `general_medicine`, and `custom`.

**DB:** add versioned profile fields or a `course_study_profiles` table.
**API:** read/update profile with Zod validation.
**UI:** three-step minimal onboarding; defer optional settings.
**RLS:** owner only.
**Tests:** validation, ownership, date boundaries.
**Done when:** profile is used by daily prescription and onboarding completion is tracked.
**Size:** M

#### Implementation record — 2026-07-13

- `course_study_profiles`を教材ごとに一意なversioned recordとして追加した。`learning_mode`、指定された6種類の`exam_type`、`learner_level`、`exam_date`、`daily_study_minutes`、`goal`、`generation_preference`、`onboarding_completed_at`を保持する。
- 既存courseは未完了profileへ安全にbackfillする。owner/course不整合をtriggerで拒否し、RLSと`authenticated` table privilegeで本人だけにread/insert/update/deleteを許可する。
- `/api/study-profiles`はユーザーJWTのcaller-scoped Supabase clientだけを使い、Zodとユーザーtimezone基準の試験日境界を検証する。サービスロールと特権mutation RPCは使用しない。
- `/onboarding`の3ステップUIと`/settings`の後編集UIを実装した。目標と生成preferenceは初期onboardingで要求しない。
- Unit Test、in-memory lifecycle Integration Test、fresh local Migration reset、local 2-user cross-tenant RLS（read/update/delete/owner forgery）を実行した。`profile_version`は更新ごとに増分する。

**P6-01 status: implemented.** `onboarding_completed_at`は追跡済みである。P6-04が`toDailyPrescriptionProfile`のplanning inputを実際のqueue/処方へ使う統合確認は、P6-04の後続完了ゲートとする。P6-04完了までは、保存済みprofile値は日次キューへ反映されない。

---

### P6-02 Grounding-quality v1

**User story:** As a learner, I can see whether a generated question is strongly supported by my PDF.

Deterministic checks:

- source document exists
- source chunk exists and belongs to the document
- page range is valid
- source excerpt is non-empty
- answer or accepted answer has lexical support in the evidence where applicable
- page/chunk links are internally consistent
- duplicate and answer-leak flags are absent
- AI validation status is acceptable
- user has approved the object

Statuses: `grounded`, `weak_evidence`, `ambiguous_answer`, `page_mismatch`, `missing_source`, `duplicate_candidate`, `answer_leak`, and `needs_human_review`.

Avoid a single opaque score in the first version. Store flags plus a derived status.

**DB:** `grounding_status`, `grounding_flags`, `grounding_checked_at`, `grounding_version`.
**UI:** simple badge and expandable evidence panel.
**Tests:** each flag, source ownership, signed URL.
**Done when:** users can open exact source context and weak items cannot be silently auto-approved.
**Size:** M

#### Implementation record — 2026-07-13

- `learning_objects`へ`grounding_status`、許可値を制約した`grounding_flags`、`grounding_checked_at`、単調増加する`grounding_version`を追加した。statusは`grounded`、`weak_evidence`、`ambiguous_answer`、`page_mismatch`、`missing_source`、`duplicate_candidate`、`answer_leak`、`needs_human_review`を型安全に扱う。
- 判定は元PDF、chunk/document対応、ページ範囲、正規化済み抜粋、答え・許容解答、answer leak、duplicate candidate、validation、承認状態から決定論的に導く。文字列はUnicode NFKC、大小文字、全半角、空白・改行・句読点を正規化し、完全一致に加えて80%のdistinct bigram coverageだけを許可する。意味的な類似だけではgroundedにしない。
- representative statusの優先順位は `missing_source` → `page_mismatch` → `answer_leak` → `ambiguous_answer` → `duplicate_candidate` → `weak_evidence` → `needs_human_review` → `grounded`。全flagを失わず保存する。
- 生成直後、duplicate link保存後、承認/非公開/削除操作後、根拠・回答・許容解答・status・validation・userEditedが変わった後、手動再検証で再計算する。編集時はトリガーが旧結果を`needs_human_review`へ無効化してtimestampを消去する。再検証RPCだけが品質列を書き込める。
- 標準学習キューと`create_study_session` RPCは`approved`かつ`grounded`だけを対象にする。安全側のv1方針として`weak_evidence`も自動出題しない。承認は根拠品質を上書きしない。
- 一覧・詳細・回答後画面でPDF名、実ページ、抜粋、自然な日本語のstatus/flag、最終検証日時を表示し、5分で失効するsigned URLで該当ページを開ける。詳細画面から手動再検証できる。
- local Supabaseのfresh reset、2ユーザーRLS/RPC/Storage検証、grounded-only session検証、Unit/Integration/Migration testを実行した。再現は`npx supabase db reset --local`の後に`npm run verify:p6-02:local`を実行する（テスト用認証情報やkeyは保存しない）。

**P6-02 status: implemented.** P6-03のユーザーフィードバックとP6-04のdaily prescriptionは後続チケットであり、本機能の完了範囲には含めない。

---

### P6-03 Quality feedback

**User story:** As a learner, I can quickly tell the app why a question is good or bad.

Feedback types: `good_question`, `too_easy`, `too_hard`, `too_detailed`, `ambiguous`, `weak_evidence`, `wrong`, `duplicate`, `exam_important`, and `exam_unimportant`.

**DB:** `learning_object_feedback`.
**API:** create/update/delete own feedback.
**UI:** one-tap feedback after answer and in review screen; comments optional.
**RLS:** owner only; no other user's feedback visible.
**Tests:** validation, duplicate feedback policy, cross-tenant isolation.
**Done when:** feedback can be segmented by question type and course profile. Provider/model/prompt-version tracking is a P6-P1 prerequisite; P6-03 preserves the current `generation_item_id` reference rather than inventing a version value.
**Size:** S

#### Implementation record — 2026-07-13

- `learning_object_feedback`を追加し、10種類のfeedback type、5種類のsource context、任意コメント、session/review-log参照を保存する。同一`user_id`・Learning Object・typeは一意で、同じtypeの再タップはtoggle解除とする。異なるtypeは併存できる。
- PDF本文、source excerpt全文、prompt、answer、学習者回答は複製しない。代わりにcourse ID、Learning Object type/status、grounding status、`user_edited`、`generation_item_id`、存在する場合のcourse profile versionをスナップショットし、安全な集計に使う。
- browserへの直接mutation権限を付与せず、caller-scoped user JWTから呼ぶ`SECURITY DEFINER` RPCが`auth.uid()`、Learning Object所有権、任意session/review-logの所有権を確認してmetadataをサーバー側で導出する。selectはowner-only RLSである。
- 問題詳細、問題確認一覧、学習セッションの回答表示後に、FSRSのAgain/Hard/Good/Easyとは明確に分離した展開式・1タップのフィードバックUIを追加した。任意コメントの更新、解除、失敗時の再試行を提供する。
- `weak_evidence`、`wrong`、`ambiguous`、`duplicate`はgroundingとの相関分析対象だが、報告だけでgrounding status、問題本文、ユーザー編集、学習キューを自動変更しない。自動修正・自動プロンプト変更・単一報告による自動非表示は実装しない。
- Unit/Integration/Migration testとfresh local Supabase reset、2-user RLS/RPC実測を追加した。再現は`npx supabase db reset --local`後に`npm run verify:p6-03:local`を実行する。ローカル認証情報やtest passwordは保存・出力しない。

**P6-03 status: implemented.** P6-04 daily learning prescription以降は未実装であり、Phase 6 P0全体の完了を意味しない。

---

### P6-04 Daily Learning Prescription v1

**User story:** As a busy learner, I know exactly what to study today and can finish within my available time.

Inputs: due reviews, overdue duration, average response time, daily study minutes, exam date, learning-object importance, review lapses, unlearned approved items, and chapter coverage.

Rules:

1. Reserve time for due and overdue reviews first.
2. Add new items only within remaining time.
3. Prioritize essential/important items and weak areas.
4. Keep FSRS state untouched; this service chooses queue order and new-item volume.
5. If workload exceeds available time, show a realistic carryover plan.
6. Explain selection reasons.

Outputs: due count, overdue count, new count, estimated minutes, priority topics, reason codes, seven-day forecast, and plan status (`on_track`, `at_risk`, `overloaded`).

**DB:** prescriptions can initially be computed and cached; persist snapshots if needed for analytics.
**API:** get today's plan; start session from plan.
**UI:** primary dashboard card.
**Tests:** daily-minute cap, no-new-item overload, exam boundaries, timezone, deterministic ordering.
**Done when:** a user can start a session from the prescription and complete it without exceeding the estimate by more than a defined tolerance in median beta usage.
**Size:** L

#### Implementation record — 2026-07-13

- `study_prescriptions`と`study_prescription_items`を追加し、ユーザー・course・ユーザーtimezoneの日付・profile version・algorithm version・入力fingerprintで同一スナップショットを再利用する。profile、review state/history、Learning Objectが変わればfingerprintが変わり、新しい処方を保存する。開始・完了時刻、見積り/実績比較、deferred数、7日forecast、chapter/topicを保存する。
- `daily_study_minutes`を秒単位budgetに変換する。問題ごとの見積りはobject平均回答時間、同typeのユーザー平均、ユーザー全体平均、形式別の安全な既定値の順に求め、確認・解説・Ratingを含める。期限超過→当日due→残余時間の新規の順で、budgetを超えるdueは削除せず`deferred_due_count`として表示する。
- course profileの`learning_mode`、`exam_type`、`learner_level`、`exam_date`、`daily_study_minutes`、`goal`、`generation_preference`、ユーザーtimezoneを入力として使用する。exam typeは既存categoryへの重みだけに使い、PDF外の医学知識や新taxonomyを推測しない。exam日、重要未学習数、review負荷、見積り時間から`on_track`、`at_risk`、`overloaded`、`no_exam_date`、`completed`を決定する。
- `save_study_prescription`、`start_study_prescription`、`delete_study_prescription`は`auth.uid()`、active course、current profile version、`approved && grounded` Learning Objectを再確認する固定`search_path`のRPCである。直接table mutationは拒否し、owner-only RLSに加えてauthenticatedにはselectだけを付与する。
- 処方から既存の`create_study_session`を呼び、`study_sessions.prescription_id`とsession itemを対応付ける。処方itemは回答だけで完了にせず、既存の`record_study_review`がsession itemを完了した時だけtriggerで同期する。FSRSのstate/difficulty/stability/retrievability/dueはP6-04が変更しない。
- DashboardにはP6-05ではない最小カードを追加した。今日の時間、due/new/overdue、試験日、status、選定理由、優先テーマ、近似であることを明示した7日forecast、過負荷の穏やかな選択肢、開始・再計算を表示する。
- Unit/Integration/Migration test、fresh local reset、実ユーザー2名のRLS/RPC/forgery/session completion検証を追加した。再現は`npx supabase db reset --local`後に`npm run verify:p6-04:local`で行う。P6-05以降、特に本格dashboardとProduct Eventは未実装である。
- ブラウザE2E runnerは既存でないため今回追加していない。手動確認は、ログイン→active course選択→`/dashboard`で処方カード表示→理由/forecast確認→「この処方で学習を開始」→`/review`で回答とRating→dashboard再読込で完了数を確認、の順で行う。認可・snapshot・session completionの主要境界は`verify:p6-04:local`が実Supabaseで自動検証する。

**P6-04 status: implemented.** P6-01の後続統合ゲート（profileのdaily minutes、exam context、timezoneの実利用）は完了した。Phase 6 P0全体の完了ではない。

---

### P6-05 Actionable dashboard

**User story:** As a learner, I open the app and immediately know my next action.

Top section: start today's plan, estimated minutes, due reviews, new items, overdue items, priority topic, and days to exam.

Secondary: seven-day forecast, chapter coverage, needs-review item count, and recent outcomes.

Every metric must link to an action. Avoid decorative analytics.

**Done when:** no placeholder data; mobile-first; empty/loading/error states.
**Size:** M

#### Implementation record — 2026-07-13

- `/api/study/dashboard` now returns a caller-scoped, Zod-validated summary assembled server-side from active courses, cached P6-04 prescription snapshots, compact Learning Object/FSRS/feedback/session columns, and bounded recent history. The browser makes one dashboard request rather than fan-out requests. It does not read source excerpts, prompts, answers, learner answers, or PDF content.
- The primary action is deterministic: active/paused session, selected/current prescription, plan generation, problem approval, then PDF upload. It shows the current course’s estimate, due/new/overdue counts, status, days to exam, topics, and snapshot time. P6-04 remains the only creator/recalculator of prescriptions, and the existing start RPC remains the only prescription-to-session transition.
- Active courses remain visible. Selection is deterministic by active session, overdue count, overloaded/at-risk state, nearest exam, essential unlearned items, then Japanese title. The selected course has a full persisted prescription; other courses use safe snapshot overview fields only.
- The dashboard displays Japanese, icon-backed plan status; reason-code labels; explicit approximate seven-day forecast and daily capacity delta; non-mastery chapter coverage; grounding/feedback quality counts; and bounded recent session summaries. It has no tracking calls (P6-06) and no sample-course/onboarding feature (P6-07).
- A chapter-scoped course session filters only existing `approved && grounded` objects before using the existing FSRS ranking and `create_study_session` RPC. It does not alter FSRS scheduling rules or add a migration.
- The manual procedure and automated/local verification boundary are recorded in [P6_05_DASHBOARD_VERIFICATION.md](P6_05_DASHBOARD_VERIFICATION.md).

**P6-05 status: implemented.** P6-06 is implemented below. P6-07 onboarding/sample course remains incomplete; Phase 6 P0 as a whole is not complete.

---

### P6-06 Product events and activation

**User story:** As the product owner, I can tell whether users reach the first study value without storing private study content.

Implement the first-party events in [METRICS.md](METRICS.md) without external analytics providers.

Constraints:

- no raw PDF content
- no raw answer text
- no patient data
- no API keys
- deletion cascade or deletion workflow
- owner-scoped access

**DB:** `product_events` with restricted metadata schema. Review-log metric snapshots preserve only question type, approval/grounding state, pre-reveal answer submission, prior exposure, immediate-relearning, and test-data flags.
**Done when:** activation, TTFV, D1/D7, and WVRR are calculated from authoritative domain tables; Events remain observations only.
**Size:** M

#### Implementation record — 2026-07-14

- Added first-party Product Events with typed taxonomy/version/source/route values, owner-scoped entities, 180-day retention, user cascade, entity `SET NULL`, direct-mutation denial, and a fixed-search-path `auth.uid()` owner-checking RPC.
- Zod and database checks reject unknown/nested/free-text properties, URLs, PII-like keys, content fields, answers, credentials, and tracking identifiers. The policy is reject rather than silently drop.
- Added best-effort server/client tracking, deterministic idempotency, Activation Status, D1/D7, WVRR, protected aggregate/purge operations, and no external provider/cookie/fingerprint/analytics UI.
- Connected dashboard, course/profile, upload/processing, Learning Object, prescription, session/review, and feedback success paths. Tracking failure cannot roll back core actions.
- Added Unit/Integration tests, `verify:p6-06:local`, fresh reset, and two-user RLS/RPC/property/idempotency/activation verification. P6-07 stays out of scope.

**P6-06 status: implemented.** Phase 6 P0 remains incomplete until P6-07 is complete.

---

### P6-07 Minimal beta onboarding and sample course

**User story:** As a first-time user, I can experience the full value even if I do not have a PDF ready.

Flow:

1. Choose study goal/profile.
2. Set exam date and daily minutes.
3. Upload a PDF or select a legally safe, owner-created sample.
4. See processing.
5. Approve a small batch.
6. Start a five-minute session.

Do not require all settings up front.

**Done when:** a fresh account can reach first recall with no documentation.
**Size:** M

## P1 tickets

- Medical knowledge taxonomy
- Question-type router
- Cause/effect learning objects
- Compare/contrast learning objects
- Prompt/model version tracking
- Blinded generation evaluation set
- "Why now?" reason display refinement

## P2 tickets

- Sequence recall
- Missed-day plan rebalancing
- Batch approval UX
- Grounding calibration using feedback
- Admin-only quality dashboard
- Medical preset refinements

#### P6-07 implementation record — 2026-07-14

- `/onboarding` derives one next action and Activation progress from caller-scoped P6-06 domain status, never from Product Events or UX state.
- Users may choose the existing own-PDF route or a prepared original three-page `循環生理の基礎` demo. The demo is not live AI/extraction; it creates private user-owned Course/Document/Chunk/Knowledge Item/Learning Object rows and a user-prefixed private Storage copy.
- `user_onboarding_states` stores only version/path/last UX step/sample course/dismiss-resume-completion timestamps. RPCs use `auth.uid()` and fixed search paths; completion is reconciled from Activation only.

**P6-07 status: implemented and locally verified. Phase 6 P0 is complete after its cross-ticket local verification.**

## P6-P1-01 Medical Knowledge Taxonomy — implemented 2026-07-14

`medical-v1`を医学コースだけへ加算する。5軸63用語のread-only registryとowner-scoped assignmentを持ち、既存generic categoryとPDF provenanceを置き換えない。manual確認はsuggestedより優先し、rejectedは無効、active primaryはdiscipline/organ system/knowledge kind/clinical taskで1件、organ secondaryとexam relevanceは複数を許す。

既存categoryの決定論的backfill、13件Sample Courseのversioned分類、Knowledge Item一覧/問題詳細/Dashboard summary、AND/OR filter、privacy-safe Product Events、医学新規問題のexam-aware tie-breakerを実装した。due/overdue/FSRS、generic course、新問題形式、LLM自動分類、Generation Router、prompt/model完全versioningは変更していない。検証は[P6_P1_01_MEDICAL_TAXONOMY_VERIFICATION.md](P6_P1_01_MEDICAL_TAXONOMY_VERIFICATION.md)を正とする。

**P6-P1-01 status: implemented and locally verified. Next: P6-P1-02 Question-type Router.**

## P6-P1-02 Question-type Router — implemented 2026-07-14

`question-router-v1`は、今回のmanual override、course profile、confirmed taxonomy、安全な`deterministic_backfill`、legacy category、generic fallbackの順で、実装済み`atomic_qa | cloze`だけを決定論的に選ぶ。未確認のgeneration suggestionは使わず、rejectedは無視する。未実装のCause/Effect、Compare/Contrast、Sequence Recall、caseが適切でもAtomic Q&Aへ縮退し、`unsupported_future_type`と確認要否を残す。

判断は`question_route_decisions`へversion、理由、taxonomy/profile snapshot、fallback、duplicate action、工程状態とともに保存する。approved、user-edited、user-confirmed、reviewed問題は上書きせず、明示操作でも別candidateを作る。生成は既存provider、Zod、provenance、Grounding、未承認保存、user approvalを通る。詳細は[P6_P1_02_QUESTION_ROUTER_VERIFICATION.md](P6_P1_02_QUESTION_ROUTER_VERIFICATION.md)を正とする。

**P6-P1-02 status: implementation complete; final local verification is recorded separately. Next: P6-P1-03 Cause/Effect Learning Objects.**

## P6-P1-03 Cause/Effect Learning Objects — implemented 2026-07-14

`cause_effect`は`cause-effect-v1`のversioned schemaで、`cause_to_effect | effect_to_cause`、cause、effect、短答互換のprompt/answer、accepted answers、説明、PDF document/chunk/page/excerpt、server由来generation provenanceを保持する。`question-router-v2`はconfirmed/safe taxonomyだけでなく、根拠文章中の単一かつ明示的な因果表現を必須とする。因果根拠なし、方向曖昧、関連・相関のみ、複数因果ではAtomic Q&Aへ縮退し、理由を保存する。generic courseは自動選択せず、明示的因果根拠があるmanual overrideだけを許す。

provider出力はZod、provenance、単一因果・方向・回答漏洩・cause/effect支持・accepted answer支持を検証する。専用Grounding flagsはweak/ambiguousへ決定論的に写像され、`approved && grounded`以外は学習キューへ入らない。UIは推奨理由、manual type/direction、因果構造、元PDF根拠を表示し、回答後だけcause/effectを開示する。Study、Feedback、FSRS、Daily Prescription、Dashboard/metricsは既存経路を再利用し、FSRS scheduling式は変更しない。検証は[P6_P1_03_CAUSE_EFFECT_VERIFICATION.md](P6_P1_03_CAUSE_EFFECT_VERIFICATION.md)を正とする。

**P6-P1-03 status: implementation complete; final local verification is recorded separately. Next: P6-P1-04 Compare/Contrast Learning Objects.**

## P6-P1-04 Compare/Contrast Learning Objects — implemented 2026-07-14

`compare_contrast`は`compare-contrast-v1`で、2対象、`similarities_and_differences | differences_only | choose_distinguishing_feature`、2〜4個の共通軸、構造化した類似点/相違点、完全なPDF provenanceを保持する。`question-router-v3`はtaxonomyだけで選ばず、明示された2対象、共通軸、source-supportedな差異を必須とし、不足・軸不一致・差異不足・generic自動選択をAtomic Q&Aへfallbackする。

provider出力はZod、provenance、subject/axis/point、scope、answer leakを検証し、未承認candidateとして保存する。専用Grounding、編集後の失効/履歴/再検証、手動mode、明示再生成、縦並びStudy表示、Feedback、既存FSRS/Prescription/Dashboard/metricsへ接続した。詳細は[P6_P1_04_COMPARE_CONTRAST_VERIFICATION.md](P6_P1_04_COMPARE_CONTRAST_VERIFICATION.md)を正とする。

**P6-P1-04 status: implemented and locally verified. Sequence Recall and case formats remain unimplemented. Next: P6-P1-05 prompt/model version tracking.**
