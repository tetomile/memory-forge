# Data model

## Ownership graph

```text
auth.users 1─1 profiles
auth.users 1─N courses 1─N documents 1─N document_chunks
                  └─0..1 course_study_profiles
                  └─N knowledge_items ─N learning_objects
auth.users 1─N review_states / review_logs / study_sessions
study_sessions 1─N study_session_items ─1 learning_objects
study_prescriptions 1─N study_prescription_items ─1 learning_objects
study_prescriptions 0..1─N study_sessions
documents 1─N processing_jobs
processing_jobs 1─N knowledge_extraction_batches 1─N knowledge_items
knowledge_items N─N duplicate/contradiction candidates
auth.users 1─N product_events (optional entity references use SET NULL)
medical_taxonomy_terms 1─N knowledge_item_taxonomy_assignments N─1 knowledge_items
```

Knowledge Itemの前提・関連はjoin table、チャンク根拠は`knowledge_item_sources`で正規化する。Learning Objectは単一の主文書・ページ・抜粋に加え、`source_chunk_ids`で複数根拠を保持する。

## Integrity decisions

- UUID primary key、UTC `timestamptz`、列挙値はPostgres enum。
- `courses.user_id`を所有権の根とし、子はcascade delete。レビュー履歴はlearning object削除時cascadeする。
- Storage objectとDB行はDB外部キーで結べないため、削除サービスがStorageを先に削除し、失敗を再試行可能に記録する。
- `documents.text_character_count`と`text_page_count`でOCR判定結果を追跡する。
- Phase 2のpage chunkは必ず`page_start = page_end = PDF実ページ番号`とし、空ページも空文字chunkとして保存する。ページ番号を圧縮しない。
- Phase 3のKnowledge Itemは`source_document_id`、`source_page_start/end`、`source_excerpt`、`source_chunk_ids`と正規化joinの両方を保持する。constraint triggerがdocument・page・chunk整合性を検証する。
- `knowledge_extraction_batches`はjob、document、course、batch index、input hash、chunk IDs、page range、attempt/errorを保存し、失敗範囲retryのcheckpointにする。
- Knowledge Item statusは`draft | needs_review | approved | hidden | deleted`。importanceは`excluded`を追加する。
- hierarchyは`chapter | heading | theme | concept`、`parent_id`、`hierarchy_path`で保持する。parentは同一courseに制約する。
- 重複・矛盾は`knowledge_item_candidate_links`へ候補として保存し、どちらを正しいとするか自動決定しない。
- document削除はKnowledge Item、Learning Object、chunk、jobへcascadeする。Storageは先に削除する。
- `review_states`は`(user_id, learning_object_id)`で一意。FSRSが必要とするstate、difficulty、stability、retrievability、due、last review、scheduled/elapsed days、learning steps、reps、lapsesとlibrary versionを欠損させない。
- review logは監査可能な追記型。自動判定、ユーザー修正、前後state、前後due、session、idempotency keyを別列に保存し、過去値を書き換えない。
- `study_session_items`はsession内の順序と完了logを保持し、同じLearning Objectを同一sessionへ重複登録しない。state/log/session/itemの書込みは所有権を検証するRPC transactionに限定する。
- `course_study_profiles`はcourseごとに一意で、course ownerと同じ`user_id`、更新ごとの`profile_version`、onboarding completionを持つ。profileの試験日・利用可能時間・試験contextはP6-04のplanning inputであり、FSRS stateを変更しない。
- `learning_objects`のGrounding Quality v1は`grounding_status`、許可された`grounding_flags`配列、最終確認時刻、単調増加`grounding_version`を持つ。元PDF・chunk・ページ・抜粋・回答/許容解答の決定論的検証の結果であり、クライアント入力で直接更新できない。通常キューは`approved && grounded`だけを読む。
- `learning_object_feedback`は`(user_id, learning_object_id, feedback_type)`で一意とする。typeは肯定、難易度・粒度、品質問題の10種類、source contextは5種類である。任意コメントは1000文字以下で、PDF本文、根拠抜粋、問題・答え、学習者回答を複製しない。
- feedbackはcourse ID、Learning Object type/status、grounding status、`user_edited`、`generation_item_id`、存在するcourse profile versionだけを安全なスナップショットとして保持する。prompt/provider/modelの正規version列はまだ存在しないため、P6-P1のversion trackingより前に推測値を保存しない。
- `study_session_id`と`review_log_id`は任意参照であり、付与する場合は同じuserかつ同じLearning Objectを所有するrecordだけを受け入れる。Learning Object削除時はfeedbackもcascadeし、session/log削除時は参照をnullにする。
- `study_prescriptions`はユーザー、active course、ユーザーtimezoneの日付、profile version、algorithm version、入力fingerprintの不変スナップショットである。due/overdue/new/deferred count、秒/分budget、exam status、priority topics、7日forecast、開始・完了を持つ。同じ入力はunique constraintで再利用し、profile/review/object変化は新しいfingerprintで比較可能にする。
- `study_prescription_items`は処方時点のqueue種別・順番・見積り・reason code・due/overdue/importance/chapter snapshot・新規判定・session item・完了時刻を持つ。prescription内のLearning Objectと順番は一意、親削除時はcascade、Learning Object削除時もcascade、Knowledge Item削除はrestrictでprovenanceを守る。
- `study_sessions.prescription_id`は処方開始sessionを任意で参照する。完了は`record_study_review`がsession itemを完了した後のtriggerだけが反映し、処方の表示・分析がFSRS scheduling列を直接更新しない。
- 頻出の所有権join、due、status、document/course、job statusへindexを置く。
- `product_events`は観測専用であり、`user_id` cascade、course/document/Knowledge Item/Learning Object/prescription/session/review-log/feedback参照の`SET NULL`、`(user_id,event_name,idempotency_key)`一意制約を持つ。本文や自由記述を入れず、event/version/source/route/properties allowlistだけを保存する。raw eventは180日後にservice-role限定の`purge_product_events`で削除できる。
- review logのP6-06 snapshotはLearning Object type、approval/grounding、pre-reveal answer input、previous exposure、immediate relearning、test flagだけであり、Product Eventへユーザー回答を複製しない。TTFV/D1/D7/WVRRはreview logs/sessionsを正とする。

完全なDDLは`supabase/migrations/`内の順序付きSQLを正とする。

`user_onboarding_states` is one row per user and contains only version, selected path, last UX step, owner sample Course, and start/dismiss/resume/completion timestamps. It does not duplicate Activation conditions. `courses.sample_version` has an owner/version uniqueness constraint; the sample uses normal Course cascade and RLS semantics.

P6-P1-01 adds a read-only `medical_taxonomy_terms` registry keyed by `(taxonomy_version, dimension, code)` and an owner-scoped `knowledge_item_taxonomy_assignments` join. Assignments store role, source, review status, confidence, and classifier version but do not copy PDF text, excerpts, prompts, answers, or FSRS state. The dimension is denormalized and trigger-validated solely to enforce effective-primary uniqueness. Generic Knowledge Items may have zero assignments.

P6-P1-02 adds owner-scoped `question_route_decisions`. Each row snapshots `question-router-v1`, selected/alternative implemented type, ordered reason codes, taxonomy version/use/fallback, generation preference, exam type, manual override, duplicate action, protected existing object, lifecycle status, generated candidate IDs, and coarse error category. It contains no PDF text, excerpt, prompt, answer, user answer, or secret. RLS ties `user_id`, `course_id`, and `knowledge_item_id` to `auth.uid()` ownership.

P6-P1-03 extends the existing owner-scoped `learning_objects` table with `cause_effect`, `schema_version`, `cause_effect_direction`, `cause`, `effect`, and bounded structured `generation_provenance`. A shape constraint requires all Cause/Effect fields for `cause-effect-v1` and forbids them on legacy Atomic/Cloze rows. Provenance contains only provider/model/prompt/router identifiers and an optional route-decision UUID; it never contains source text, answers, user text, or secrets. Existing RLS and ownership triggers remain the authorization boundary. `question_route_decisions` accepts historical v1 and new v2 snapshots and stores direction for Cause/Effect decisions. Dedicated grounding flags block weak causal evidence from the approved-grounded queue.

P6-P1-04 extends the same table with `comparison_mode`, two subjects, an allowed-axis array, and exact-key JSON arrays for similarities and differences. A shape trigger enforces distinct subjects, two to four unique axes, bounded points, mode-compatible similarities, and at least one point for every axis. Historical Atomic/Cloze/Cause-Effect rows keep empty comparison fields. Route decisions preserve v1/v2 snapshots and add v3 comparison mode/subjects/axes. Revision and Grounding triggers invalidate edited structure; existing RLS, course ownership, private Storage, cascade, and approval boundaries are unchanged.
