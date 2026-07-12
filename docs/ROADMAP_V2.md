# Roadmap V2

## Current implementation audit

This repository audit supersedes the preliminary status note in the imported roadmap package.

- Phase 0–2 were previously committed.
- Phase 3 and 4 were committed as `9fa520b feat: add knowledge and learning object pipelines`.
- Phase 5 was committed as `c78f237 feat: add FSRS study sessions`.
- Phase 5 local quality gates passed with Node 24.14.0: typecheck, lint, 25 test files / 84 tests, and build.
- Phase 5 contains `ts-fsrs@5.4.1`, FSRS state conversion, answer normalization, queue ordering, review state/log/session migrations, study APIs, review UI, a real-data dashboard, Unit Tests, in-memory Integration Tests, and migration/RLS security tests.
- Still pending: applying migrations to a fresh Supabase project, live two-user cross-tenant RLS/RPC validation, and manual full-loop verification with representative PDFs. These are environment-dependent verification tasks, not evidence that the implemented features are absent.

## Phase 5 Completion — Memory loop reliability

**Objective:** Make the core upload → approve → study → schedule loop reliable.

### Deliverables

- typecheck, lint, tests, build pass
- FSRS state persistence and all four ratings verified
- auditable review logs and study sessions
- timezone boundary tests
- approved-only learning queue
- five- and ten-minute sessions
- real-data dashboard
- fresh migration, cross-tenant RLS, and representative full-loop verification

### Non-goals

- new question formats
- advanced analytics
- monetization
- gamification

### Exit gate

No Phase 6 work merges until all quality gates pass and at least three representative PDFs complete the full loop locally. The remaining live Supabase checks are tracked in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Phase 6 — Trust and daily action beta

**Objective:** Prove that users trust generated questions and return because the app tells them what to do today.

### P0: Closed-beta core

1. Phase 5 completion
2. onboarding with medical study profile, exam date, and daily minutes
3. grounding-quality v1 and source preview
4. quality feedback
5. daily learning prescription v1
6. actionable dashboard
7. privacy-safe product events
8. activation funnel
9. internal beta feedback form
10. one legally safe sample course

### P1: Medical generation quality

1. medical knowledge taxonomy
2. question-type router
3. cause/effect
4. compare/contrast
5. "why this item now?" explanation
6. generation evaluation set using owner-created medical content
7. prompt and model version tracking

### P2: Planning and quality refinement

1. sequence recall
2. grounding calibration
3. generation quality dashboard
4. exam-plan rebalancing after missed days
5. batch approval and fast review UX
6. optional Japanese medical presets

### Exit gate

- 20–50 closed-beta users
- at least 60% activation among recruited users
- median TTFV under 12 minutes
- at least 35% D7 retention
- first-pass usable question rate at least 75%
- wrong-question report rate below 3%
- at least 50% of activated users complete three sessions in seven days

## Phase 7 — Medical depth and measurable learning

**Objective:** Become meaningfully better for medical study than general AI study apps.

### Deliverables

- medical profiles for CBT, in-school exams, Japanese national exam, and USMLE bridge
- case-based, differential diagnosis, next-test, initial-management, contraindication, and numeric-threshold questions
- medical generation quality rubric and human-reviewed benchmark set
- per-type approval/edit/error metrics, chapter coverage, and confidence calibration

### Non-goals

- external medical advice
- guideline updates not contained in source material
- public medical deck marketplace

### Exit gate

- at least 85% first-pass usable rate on the benchmark
- less than 1% factual-error rate after review on benchmark items
- medical beta users prefer Memory Forge-generated questions over generic Q&A in a blinded comparison
- D30 retention among activated users at least 20%

## Phase 8 — Closed beta to reliable product

**Objective:** Make the experience fast, mobile, understandable, and safe enough for repeated external use.

### Deliverables

- PWA and offline-friendly review queue where feasible
- mobile one-handed review and background processing status
- strict opt-in reminders, accessibility review, performance budgets, observability, and incident logging
- retry/recovery for failed jobs, export/account deletion, copyright and patient-information warnings, consent-based beta research, and support workflow

### Exit gate

- 100+ beta users
- processing success over 95% for supported PDFs
- P95 first study load under 2 seconds after generation
- support burden manageable by one operator
- no known cross-tenant access defect

## Phase 9 — Monetization and growth

**Objective:** Find sustainable unit economics without damaging retention.

### Deliverables

- generation quotas and cost controls
- free and paid plan experiments and payment integration
- usage/cost dashboard, referral waitlist or invitation links, campus ambassador experiment, and shareable non-content progress cards
- pricing interviews and annual student plan
- limits based on approved objects/pages rather than confusing token credits where possible

### Pricing hypotheses, not commitments

- Free: enough to activate and use one active course
- Student: approximately ¥600–¥900/month on annual billing
- Intensive: approximately ¥1,200–¥1,800/month for larger volumes

### Exit gate

- paid conversion from qualified active users above 5%
- gross margin target above 70% or a credible path to it
- AI cost per WVRR stable
- no major decrease in D7 retention after limits are introduced

## Phase 10 — Expansion

**Objective:** Expand the profile system after medical product-market evidence.

### Expansion order

1. pharmacy and nursing
2. professional certification
3. general university subjects
4. institutional pilots
5. optional integrations and import/export

### Deliverables

- profile SDK/configuration
- domain-specific taxonomies
- organization roles and data boundaries
- instructor-approved material workflow
- aggregated privacy-safe analytics
- institutional contracts and compliance review

### Entry gate

Do not begin until the medical segment demonstrates repeat usage, willingness to pay, and a repeatable acquisition channel.
