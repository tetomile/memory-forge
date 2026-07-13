# P6-06 Privacy-safe Product Events verification

## Scope and environment

- Verification date: 2026-07-14
- Runtime: Node.js 24.14.0
- Database: local Supabase through Docker Desktop
- Migration: `20260713180000_phase6_product_events.sql` after the existing ten ordered migrations
- External providers: none. No analytics SDK, cookie, fingerprinting, external transmission, or Product Analytics UI was introduced.

## Taxonomy and privacy boundary

`product_events` stores only a typed name/version/source/route, timing, app version, owner-checked entity references, deterministic idempotency, and a shallow event-specific properties allowlist. The taxonomy is defined in `features/product-events/schema.ts` and includes dashboard, course/profile, upload/processing, generation/approval/grounding, prescription, session/recall, feedback, and activation events.

Zod and SQL reject unknown keys, nested JSON, oversized payloads, PII-like keys, URLs, free text, PDF names/paths/content, source excerpts, prompts, answers, user answers, comments, goals, credentials, IP/user-agent/fingerprint/cookies. The decision is **reject**, not silent dropping. Events are observations; review logs/states, sessions, prescriptions/items, feedback, and grounding remain authoritative.

## RLS, RPC, and idempotency verification

After `npx supabase db reset --local`, `npm run verify:p6-06:local` creates two normal local Auth users without persisting their credentials. It verifies:

- owner select and direct client insert/update/delete denial;
- cross-user event select denial;
- `record_product_event` rejection for foreign course, document, Knowledge Item, Learning Object, prescription, session, review log, and feedback IDs;
- property/privacy rejection in the RPC;
- `(user_id, event_name, idempotency_key)` deduplication;
- no rollback of an already-successful course action when event persistence is rejected;
- service-only denial of `purge_product_events` to an authenticated user.

The RPC obtains `auth.uid()`, has `SECURITY DEFINER` with a fixed search path, checks every supplied entity ownership chain, and accepts no user ID argument. `product_events` exposes select only to the owner under RLS.

## Activation, TTFV, retention, and WVRR

The verification fixture completes course/profile, private PDF registration, processing job completion, ten approved/grounded Learning Objects, and five saved session-linked recalls. It verifies one event per activation milestone and exactly one `user_activated` record. `refresh_own_activation_milestones` returns caller-only status and no other user's domain facts.

TTFV is account creation to first valid recall. Valid recalls require approved/grounded snapshots, pre-reveal answer input, a saved review log, linked session, and no test flag. D1/D7 use profile timezone with `Asia/Tokyo` fallback and authoritative valid reviews or completed sessions. WVRR requires a seven-day window, approved/grounded snapshots, pre-reveal input, Good/Easy, a prior exposure of at least 24 hours, no immediate relearning, and no test data. The fixture checks safe empty/count responses; Unit Tests cover calendar boundaries, 24-hour eligibility, immediate-relearning exclusion, and zero division.

## Event wiring and failure isolation

Events are emitted after successful dashboard, course/profile, upload/processing, Learning Object generation/approval/edit/rejection/grounding, prescription, session/review, and feedback operations. Client interaction observations use the same-origin Route Handler; all tracking is best-effort. A tracking failure emits only a coarse event/category diagnostic and never includes study content, identifiers, or secrets.

## Raw retention and purge

Raw Product Events are retained for 180 days. User deletion cascades events; individual entity deletion preserves observations while setting that reference to null. A protected maintenance environment can run:

```sql
select public.purge_product_events(now() - interval '180 days');
```

Cron scheduling is deliberately not added in P6-06. It is a follow-up operational task; the function is executable by `service_role` only.

## Commands and results

```text
npx supabase db reset --local                         passed (11 migrations)
npm run verify:p6-06:local                            passed
npm run typecheck                                     passed
npm run lint                                          passed
npm run test                                          passed (39 files / 169 tests)
npm run build                                         passed
git diff --check                                      passed
```

## Manual/browser boundary and known limitations

No browser E2E runner is installed. Route/component behavior is covered by Unit/Integration tests and the local two-user Supabase script; a production Supabase project and production browser run remain environment-dependent. Historical review logs created before this migration do not receive invented metric snapshots, so TTFV/WVRR filters only use rows with explicit post-migration evidence. P6-07 onboarding UI is not implemented.

## Final P6-06 decision

P6-06 quality gates, Fresh Migration, and local two-user verification passed. It does **not** complete Phase 6 P0; P6-07 remains next.
