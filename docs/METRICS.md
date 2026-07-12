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
