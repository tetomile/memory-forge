# P6-P1-04 Compare/Contrast verification

## Scope and environment

- Verified: 2026-07-14 (Asia/Tokyo)
- Base commit: `ceb9ff2 feat: add cause effect learning objects`
- Node.js: `v24.14.0`
- Supabase CLI: `2.109.1` (project devDependency)
- Docker client/server: `29.6.1 / 29.6.1`
- Local database: fresh reset through all 16 ordered migrations
- Browser E2E runner: intentionally not added by this ticket

This ticket adds only `compare_contrast`. Sequence Recall, case questions, differential-question workflows, complete prompt/model registry work, and a blinded benchmark remain out of scope.

## Implemented contract

`compare-contrast-v1` has three modes: `similarities_and_differences`, `differences_only`, and `choose_distinguishing_feature`. It requires two distinct subjects, two to four shared typed axes, one to four bounded evidence points, at least one difference, complete document/chunk/page/excerpt provenance, and bounded server-derived generation provenance. Similarities and differences are structured objects rather than free-form tables.

`question-router-v3` uses comparison taxonomy only as a candidate signal. It requires two explicit source subjects, shared supported axes, and a supported difference before automatic or manual Compare/Contrast routing. Missing subjects, mismatched axes, insufficient differences, generic automatic routing, and weak manual evidence fall back to Atomic Q&A with typed reasons. Existing manual/profile/taxonomy/legacy/generic ordering and protected-object duplicate behavior remain intact.

The provider boundary remains exchangeable. Structured output is Zod-validated before persistence, then the pipeline applies provenance, source, scope, answer-leak, subject/axis/point, mode, and answer checks. New candidates remain unapproved. Editing comparison structure writes a revision, sets `user_edited`, invalidates approval/Grounding, and requires explicit reapproval plus revalidation. Regeneration creates a separate candidate and does not overwrite approved, user-edited, confirmed, or reviewed content.

## Migration and access verification

Migration `20260714230000_phase6_compare_contrast_learning_objects.sql`:

- adds the enum/regeneration values and comparison columns to the existing Learning Object table;
- preserves old schema/router snapshots while accepting `question-router-v3`;
- enforces exact JSON point keys, distinct subjects, unique allowed axes, mode-compatible point counts, and complete axis coverage;
- adds comparison snapshots to owner-scoped route decisions;
- adds deterministic Grounding flags, status mapping, invalidation, and revision audit support;
- grants only required content columns and revokes helper/trigger function execution.

`npx supabase db reset` passed from an empty local database. `npm run verify:p6-p1-04:local` created two actual Auth users and verified both directions for Learning Object/route snapshot select, update, delete, Grounding RPC, Feedback RPC, Study RPC, private Storage signed URL, route `user_id` forgery, and foreign Product Event references. It also verified all three modes, source-backed revalidation after edit, owner approval, Study Session, review log/state, FSRS due/state update, prescription completion, quality feedback, dashboard retention, type metrics, and event-failure isolation. No password, key, PDF text, answer, or token is persisted in this document or Git.

## Automated and regression verification

- Unit/Integration/Migration: 48 files, 228 tests passed.
- `verify:p6-p1-01:local`: medical taxonomy and Sample classifications passed.
- `verify:p6-p1-02:local`: Atomic/Cloze/Generic router, bidirectional RLS/RPC/Storage, and event isolation passed.
- `verify:p6-p1-03:local`: Cause/Effect both directions, Grounding, Study/FSRS/Prescription, and event isolation passed.
- `verify:p6-07:local`: Sample Course idempotency, private Storage, Activation/TTFV, and five recalls passed.
- `verify:p6-06:local`: Product Event ownership, privacy, activation, retention, and failure isolation passed.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm run test`: passed.
- `npm run build`: passed.
- `git diff --check`: passed.

The comparison unit suite covers schema/modes, subject identity, axes/points, source support, axis mismatch, insufficient differences, scope, answer leak, accepted answers, labels, router selection/fallback/manual behavior, duplicate decisions, snapshots, and event type allowance. The fake-provider integration suite exercises each mode through structured generation, provenance, validation, and unapproved persistence. Local Supabase verification covers stateful integration boundaries that do not belong in an in-memory test.

## Manual UI procedure

1. In a medicine Course, open a Knowledge Item whose excerpt explicitly compares two subjects on shared axes.
2. Preview routing and confirm the Compare/Contrast reason, mode, subjects, axes, and PDF provenance. Repeat with weak evidence and confirm Atomic fallback.
3. Generate with a configured server-only OpenAI credential; confirm the new candidate is unapproved and existing protected objects are unchanged.
4. Edit a subject/axis/point, save, revalidate, approve, and start a five-minute session.
5. On a narrow viewport, answer before reveal; confirm the result uses vertically stacked cards, then submit one FSRS rating and quality feedback.
6. Confirm the review, due date, prescription completion, recent session, dashboard, and type metric appear through existing paths.

## Known limits and final decision

The installed environment has no real OpenAI credential and no Browser E2E runner, so live provider output and automated pixel/interaction traversal are not claimed. Structured fake-provider integration, real local Supabase state transitions, and a manual UI procedure cover the ticket boundary. Deterministic Japanese/English comparison-marker and lexical support rules are intentionally conservative and may under-route implicit comparisons; blinded clinical-quality calibration remains a future ticket.

**Decision:** P6-P1-04 is implemented and locally verified. The next ticket is P6-P1-05 prompt/model version tracking unless the authoritative roadmap reorders P1 work.
