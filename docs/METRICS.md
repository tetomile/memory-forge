# Metrics

## North Star Metric

### Weekly Verified Retained Recalls (WVRR)

The weekly count of unique user–learning-object review events that meet all of the following:

- the learning object is `approved`
- grounding quality is acceptable
- at least 24 hours have elapsed since the prior exposure or initial learning
- the answer was submitted before revealing the solution
- the answer was automatically judged correct or manually confirmed correct
- the final rating is Good or Easy
- the event is not an immediate relearning step

WVRR measures retrieval rather than content generation, rewards durable memory rather than session length, requires trustworthy objects, and is harder to inflate with duplicate cards.

Guardrails: median WVRR per Weekly Active Learner, percentage of WVRR with hints, error-report rate, median reviews per retained item, and user-reported study burden.

## Funnel definitions

### Activation

A user activates when, within 24 hours of account creation, they create or configure a course, upload at least one PDF, complete processing, approve at least 10 learning objects, and complete a study session containing at least five recall attempts.

### Time to First Value

Time from `pdf_upload_started` to the first completed recall attempt on an approved, grounded learning object.

Targets: closed-beta median under 12 minutes; later target under 6 minutes.

## Retention

- **D1 retention:** activated users with at least one recall attempt on the calendar day after activation.
- **D7 retention:** activated users with at least one completed study session on days 6–8.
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
| Quality feedback submitted | feedback rows created（P6-06では`quality_feedback_submitted` eventへ接続予定） |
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
| 7-day retained-item rate | items correctly recalled 6–8 days after initial learning / eligible items |

## Cost metrics

- AI cost per processed PDF page
- AI cost per generated learning object
- AI cost per approved learning object
- AI cost per activated user
- AI cost per WVRR
- average tokens per generation stage
- regeneration rate

## Required product events

- account_created
- onboarding_completed
- course_created
- pdf_upload_started
- pdf_processing_completed
- pdf_processing_failed
- knowledge_generation_completed
- learning_objects_generated
- learning_object_approved
- learning_object_edited
- learning_object_rejected
- source_context_opened
- first_study_started
- recall_answer_submitted
- rating_submitted
- first_study_completed
- review_session_completed
- quality_feedback_submitted
- study_prescription_viewed
- study_prescription_started
- study_prescription_completed

Never include raw PDF text, full answers, patient information, or secrets in analytics events. These events are a Phase 6 plan, not current telemetry.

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

P6-06では`study_prescription_viewed`、`study_prescription_started`、`study_prescription_completed`をprivacy-safe eventへ接続する。現在のP6-04はview eventを保存せず、処方画面はP6-05の本格dashboardを代替しない。
## P6-05 dashboard boundary (implemented, no telemetry)

The dashboard exposes operational summaries from existing tables only: today’s P6-04 prescription, seven-day estimated load, active-course priority, chapter learning status, quality counts, and recent session results. It stores no view/click event and copies no raw learning content. P6-06 may add the privacy-safe events `dashboard_viewed`, `study_prescription_viewed`, `study_prescription_started`, `study_prescription_regenerated`, `dashboard_course_selected`, `quality_review_opened`, and `recent_session_opened`; P6-05 deliberately does not call an event API.
