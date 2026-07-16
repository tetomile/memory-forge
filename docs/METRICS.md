# Metrics

## North Star Metric

### Weekly Verified Retained Recalls (WVRR)

The weekly count of unique user–learning-object review events that meet all of the following:

- the learning object is `approved`
- grounding quality is `grounded`
- at least 24 hours have elapsed since the prior exposure
- the answer was submitted before revealing the solution
- the final rating is Good or Easy
- the review log was successfully saved, is not test/seed data, and is not an immediate relearning step

WVRR measures retrieval rather than content generation, rewards durable memory rather than session length, requires trustworthy objects, and is harder to inflate with duplicate cards.

Guardrails: median WVRR per Weekly Active Learner, percentage of WVRR with hints, error-report rate, median reviews per retained item, and user-reported study burden.

## Funnel definitions

### Activation

A user activates when, within 24 hours of account creation, they configure a course or study profile, upload at least one PDF, complete PDF processing, have at least 10 `approved && grounded` Learning Objects, and complete at least five valid recall attempts. The source of truth is the domain tables; Product Events only record reached funnel milestones.

### Time to First Value

Seconds from `accountCreatedAt` to the first valid recall attempt. A valid attempt is an `approved && grounded` Learning Object with answer input before reveal, a saved review log, a linked study session, and no test/seed flag. Uploads, page views, and event delivery are not substitutes.

Targets: closed-beta median under 12 minutes; later target under 6 minutes.

## Retention

- **D1 retention:** on the calendar day after account creation in the user profile timezone (fallback `Asia/Tokyo`), a valid recall or completed study session exists.
- **D7 retention:** on day seven after account creation in that same timezone, a valid recall or completed study session exists.
- **D30 retention:** activated users with at least one completed study session on days 27–33.
- **Weekly Active Learner:** user with at least one completed session and at least five recall attempts during the week.

## Quality metrics

| Metric | Formula |
|---|---|
| PDF processing completion rate | completed processing jobs / started jobs |
| Question approval rate | approved generated objects / generated objects reviewed |
| Question edit rate | edited objects / generated objects reviewed |
| Question rejection rate | hidden or deleted objects / generated objects reviewed |
| Error-report rate | objects reported as wrong / studied or reviewed objects |
| Weak-grounding rate | weak/ambiguous/page-mismatch objects / generated objects |
| Duplicate rate | duplicate candidates / generated objects |
| First-pass usable rate | approved without editing / reviewed objects |
| Source-open rate | source context opens / studied objects |

### P6-03 quality feedback measures

`learning_object_feedback`はP6-03で実装済みの品質シグナルであり、Product Event tableではない。次の分子はfeedback record数、率の分母は対象期間のreviewed/studied/generated/approved Learning Object数を用途に応じて明示する。raw PDF、抜粋全文、回答全文は不要である。

| Metric | Formula / grouping |
|---|---|
| Quality feedback submitted | feedback rows created（`quality_feedback_submitted` is an observation, not the source of truth） |
| Wrong-question report rate | `wrong` feedback / studied or reviewed objects |
| Weak-evidence report rate | `weak_evidence` feedback / studied or reviewed objects |
| Duplicate report rate | `duplicate` feedback / generated or reviewed objects |
| Good-question rate | `good_question` feedback / studied or reviewed objects |
| Feedback submission rate | objects with at least one feedback / eligible object impressions or reviews |
| Type/context comparison | `learning_object_type`, `source_context`, `feedback_type`でgrouping |
| Grounding correlation | `grounding_status`とgrounding関連type（weak/wrong/ambiguous/duplicate）でgrouping |
| Approval/edit comparison | snapshot `learning_object_status`、`user_edited`、`source_context`で前後を分けて比較 |
| Profile/generation comparison | `course_id`、存在する`course_study_profile_version`、`generation_item_id`をjoin/referenceとして使用 |

現在はprovider/model/prompt versionの正規fieldがないため推測値を保存しない。P6-P1のversion tracking後に、その正規ID/versionを追加して過去の`generation_item_id`と結合する。P6-03 feedbackは自動prompt変更・自動修正・自動隔離のトリガーではない。

## Learning metrics

| Metric | Formula |
|---|---|
| Due review completion | completed due items / due items offered |
| On-time review rate | due items reviewed within 24h / all due items |
| Session completion | completed sessions / started sessions |
| Median response time | median submitted response time |
| Again rate | Again ratings / review ratings |
| Hint dependency | hinted review events / all review events |
| 7-day retained-item rate | items correctly recalled 6–8 days after initial learning / eligible items. This is an aggregate long-term retention indicator, not a fixed Recall Repair requirement. |

## Cost metrics

- AI cost per processed PDF page
- AI cost per generated learning object
- AI cost per approved learning object
- AI cost per activated user
- AI cost per WVRR
- average tokens per generation stage
- regeneration rate

## P6-06 Product Event taxonomy (implemented)

First-party observations use typed `event_name`, integer `event_version`, typed source/route keys, owner-checked entity columns, deterministic idempotency, and an event-specific properties allowlist. Current names are: `dashboard_viewed`, `dashboard_course_selected`, `quality_review_opened`, `recent_session_opened`, `course_created`, `study_profile_created`, `study_profile_updated`, `document_upload_started`, `document_upload_completed`, `document_processing_completed`, `document_processing_failed`, `document_ocr_required`, `learning_objects_generated`, `learning_object_approved`, `learning_object_edited`, `learning_object_rejected`, `grounding_recheck_requested`, `grounding_recheck_completed`, `study_prescription_viewed`, `study_prescription_started`, `study_prescription_regenerated`, `study_prescription_completed`, `study_session_started`, `study_session_resumed`, `study_session_completed`, `recall_attempt_completed`, `recall_repair_reason_selected`, `recall_repair_started`, `recall_repair_completed`, `recall_repair_unavailable`, `recall_repair_question_issue`, `quality_feedback_submitted`, `quality_feedback_removed`, `activation_milestone_reached`, and `user_activated`.

Properties are shallow primitives and are rejected unless allowed for that event. Allowed classifications are counts/durations, estimated or actual minutes, completion rate, question/grounding/plan/exam/queue/feedback type, reason/error category, algorithm/profile/prompt/provider/model identifiers, and activation milestone. Raw PDF text, filenames/paths/URLs, source excerpts, prompts, answers, user answers, comments, goals, email/name, credentials, IP/user-agent/fingerprint/cookie data, and arbitrary JSON are rejected.

## P6-04 prescription snapshots (implemented, not Product Events)

`study_prescriptions`と`study_prescription_items`だけで、P6-06のevent基盤を追加せずに次を安全に集計できる。snapshotにはPDF本文、根拠抜粋全文、問題・回答、学習者回答を複製しない。

| Metric | Source / formula |
|---|---|
| Prescription generation count | `study_prescriptions` count |
| Start rate | `started_at is not null` / generated prescriptions |
| Completion rate | `completed_at is not null` / started prescriptions |
| Status completion rate | `plan_status`ごとのcompleted / started |
| Estimated vs actual error | `study_sessions.actual_minutes - estimated_minutes`、`prescription_id`でjoin |
| Due/new completion rate | itemのqueue type別`completed_at`率 |
| Deferred due | `deferred_due_count`の分布と後日処方のcarryover reason |
| Seven-day load | `seven_day_forecast`の既存dueと近似new負荷 |
| Profile result comparison | profile version、exam type、daily minutesを処方snapshotと安全にjoin |

P6-06 connects `study_prescription_viewed`, `study_prescription_started`, `study_prescription_regenerated`, and `study_prescription_completed` as privacy-safe observations. Prescription tables remain authoritative.

## Adaptive Grounded Recall Repair (implemented; no outcome claim)

Recall Repair is not a dedicated test or a fixed seven-day interval. After an immediate, grounded repair question is completed, an owner-scoped selection layer may add at most one existing Learning Object to a later Daily Prescription. It never changes FSRS fields, never displaces overdue/due work, never exceeds the saved Prescription time budget, and selects at most three follow-ups on a calendar day. The timing is derived from the course exam date; with no exam date it is selected only through the ordinary FSRS/Priority path.

`recall_repairs`, `study_prescription_items.recall_repair_id`, the linked review log, and existing privacy-safe events provide the following aggregate observations. None stores source text, question/answer text, excerpts, patient data, or user answers in Product Events. These observations support evaluation; they do not establish medical or educational effectiveness automatically.

| Observation | Source / formula |
|---|---|
| Reason selection rate / skip / question-issue rate | `recall_repairs.reason` grouped against originating Again/Hard review logs |
| Repair start and immediate completion rate | `recall_repairs.status`; immediate correctness can be computed from the linked `repair_review_log_id` judgement/rating fields |
| No-repair rate | `recall_repairs.status = 'unavailable'` among attempted eligible reasons |
| Follow-up inclusion and completion rate | non-null `study_prescription_items.recall_repair_id`, then its `completed_at` and linked session review log |
| Next-day and 3–7-day re-recall rate | follow-up target date/policy joined to its persisted review log; report only cohorts actually observed |
| Post-repair exit rate | no later session activity after a repair start, measured with an explicitly stated observation window |
| Ordinary Again versus repair path | ordinary origin logs have no `recall_repairs` row; repair-origin and follow-up rows retain only IDs and safe policy metadata |

The 3–7-day cohort is an optional, deterministic subset for long-term observation when there is room before the exam. It is not a promise that every learner receives a seven-day test.
## P6-05 dashboard boundary (implemented with P6-06 observations)

The dashboard exposes operational summaries from existing tables only: today’s P6-04 prescription, seven-day estimated load, active-course priority, chapter learning status, quality counts, and recent session results. P6-06 adds bounded view/click observations through an authenticated Route Handler, but copies no raw learning content.

P6-07 adds typed onboarding/sample events. Only onboarding/sample versions, selected path, typed step, duration, and completed-milestone count are permitted; names, paths, content, prompts, answers, goals and identifiers remain prohibited. TTFV remains the first valid P6-06 recall, not an onboarding timer.

## P6-P1-01 taxonomy observations

Implemented events are `medical_taxonomy_viewed`, `medical_taxonomy_assignment_added`, `medical_taxonomy_assignment_confirmed`, `medical_taxonomy_assignment_rejected`, and `medical_taxonomy_filter_applied`. The only properties are taxonomy version, dimension, term code, assignment source, review status, and filter count. Domain assignments—not Product Events—are the source of truth. Classified/unclassified and dimension counts describe coverage, never mastery or learning outcome.

## P6-P1-02 routing observations

Implemented events are `question_route_previewed`, `question_route_overridden`, `learning_object_generation_started`, `learning_object_generation_completed`, and `learning_object_generation_failed`. Allowed properties are limited by event to router version, selected/original type, one reason code, taxonomy/fallback booleans, generation count, and coarse error category. `question_route_decisions` and Learning Objects are authoritative; events do not decide routing, duplicate policy, approval, Grounding, or FSRS.

## P6-P1-03 Cause/Effect measures

Existing type-grouped approval, edit, rejection, weak-grounding, feedback, recall, response-time, and Product Event metrics now include `cause_effect`; no event name was added. Router v2 reason codes measure explicit causal selection versus missing/ambiguous/association-only fallback without storing source content. Cause/Effect recalls contribute to WVRR only under the same approved-grounded, delayed, pre-reveal, persisted-review conditions as Atomic/Cloze.

## P6-P1-04 Compare/Contrast measures

The same type-grouped approval/edit/rejection/Grounding/feedback/recall/response-time metrics now accept `compare_contrast`. Router v3 reason codes distinguish supported comparison routing from missing subject, axis mismatch, insufficient difference, and Atomic fallback without storing subjects, axes, comparison text, prompt, answer, or excerpt in Product Events. Comparison recalls use the unchanged approved-grounded, pre-reveal, persisted FSRS review rules; mode/axis text remains domain data rather than analytics properties.
