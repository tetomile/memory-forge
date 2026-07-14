# P6-07 Activation Onboarding verification

## 2026-07-14 local verification

- Fresh local `supabase db reset` applied all 12 ordered migrations, including `20260713190000_phase6_activation_onboarding.sql`.
- `npm run verify:p6-07:local` created two throwaway local Auth users without recording credentials. It verified sample-course reservation idempotency, caller-only onboarding state RPCs, dismiss/resume, cross-user state/course/document/LO denial, foreign sample-course rejection, private Storage download denial, and foreign Product Event denial.
- The original, repository-managed three-page `循環生理の基礎` demo PDF opened successfully. The flow stored a user-prefixed private Storage copy, Document, page-preserving Chunks, 13 Knowledge Items/approved Learning Objects, and deterministic `grounded` results.
- A five-minute existing Study Session and five existing FSRS `record_study_review` calls produced logs/state updates, Activation, and non-null P6-06 TTFV. Product Event validation failure did not remove the sample data.

## Manual browser procedure

1. Open `/onboarding`, choose own PDF or the prepared demo, and confirm one primary action and progress.
2. Own-PDF uses `/upload`, `/materials`, `/questions`, and existing profile/approval/review APIs; OCR-required documents remain blocked for normal processing.
3. The demo says “prepared demo”, creates no fake extraction/LLM animation, and copies the original PDF to the signed-in user's private Storage path.
4. Confirm source document/page/excerpt, approve 10 grounded items, start the existing five-minute session, then make five recalls.
5. Confirm `/api/activation-status` and `/api/onboarding` complete only after domain milestones, then Dashboard returns to normal primary action.
6. Test keyboard focus, narrow viewport, retry after offline request, dismiss, and Dashboard resume.

The browser runner is intentionally not added. Local integration covers DB/RLS/RPC/Storage/FSRS; responsive visual and real-browser traversal remain a manual release check. No credentials, user IDs, PDF body, or tokens are recorded.
