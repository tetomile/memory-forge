# Devpost submission copy — Memory Forge: Rounds

Updated: 2026-07-21

## Submission fields

- **Project name:** Memory Forge: Rounds
- **Tagline:** Every mistake becomes future practice.
- **Public demo:** `[PLACEHOLDER: PUBLIC_DEMO_URL — deploy d1b1f9d, intentionally enable public access, and smoke-test first]`
- **Demo video:** `[PLACEHOLDER: DEMO_VIDEO_URL — upload the final narrated video, no longer than 2:40]`
- **Source code:** https://github.com/tetomile/memory-forge

## Short description

Memory Forge: Rounds turns a missed idea in a synthetic clinical-reasoning case into source-grounded, learner-approved future practice with GPT-5.6, deterministic safety boundaries, and FSRS.

## Full description

Memory Forge: Rounds is an educational clinical-reasoning loop built around one promise: **Every mistake becomes future practice.**

A learner works through a short synthetic acute-chest-pain case using free-text reasoning. In Live Mode, GPT-5.6 interprets the answer and returns a strict structured evaluation: recognized concepts, missed concepts, unsafe assumptions, unsupported claims, evidence IDs, concise feedback, and up to three review-candidate suggestions. Deterministic application code validates every ID, controls the case state and branch, attaches fixed evidence, and calculates the risk change.

After the case, the learner sees an after-action review. A miss can become a grounded recall candidate, but nothing is scheduled automatically: the learner can edit, approve, or reject each candidate. Only approved candidates enter a browser-local preview using the same deterministic `ts-fsrs` adapter as the main Memory Forge learning system.

The account-free demo supports English and Japanese. It also includes a verified Fallback Mode that makes no external API call and is always labeled as fallback. This keeps the complete learning loop demonstrable without pretending a fixture is a Live model response.

## Inspiration

Clinical cases are memorable in the moment, but the exact reasoning mistake often disappears after the debrief. We wanted to connect the emotional clarity of “I missed that” to a concrete future recall action. The goal was not another medical chatbot. It was a constrained loop in which language understanding can personalize feedback while deterministic code preserves the case, evidence, and learning schedule.

## What it does

- Runs an account-free, five-phase synthetic case about acute chest pain: aortic dissection versus acute coronary syndrome.
- Accepts free-text clinical reasoning in English or Japanese.
- Shows recognized, missed, unsafe, and unsupported elements with fixed educational evidence.
- Changes the next step and risk display through deterministic branching.
- Produces an after-action review and one to three grounded review candidates.
- Lets the learner Edit, Approve, or Reject each candidate.
- Schedules only approved candidates in a browser-local FSRS preview.
- Provides explicit Live and verified Fallback modes.

## How it was built

The application uses Next.js 16.2-compatible App Router code on the Sites/Vinext runtime, React 19, strict TypeScript 5.9, Zod 4, Tailwind CSS 4, the OpenAI Responses API, and `ts-fsrs` 5.4.1.

The Rounds code is divided into explicit modules: a versioned synthetic case and evidence fixture; a GPT-5.6 provider adapter; a deterministic fallback provider; Zod schemas; a deterministic evaluation/branching engine; rate limiting and same-origin API handling; and a browser-local FSRS adapter. The broader Memory Forge platform includes private Supabase Storage, PostgreSQL Row Level Security, page/chunk provenance, grounded content generation, approval workflows, and review scheduling, but the public Rounds demo does not require an account or database write.

## How Codex was used

Codex was used as a repository-level engineering collaborator. It helped inspect the existing architecture and Git history, lock the MVP scope, make the GPT/deterministic trust boundary explicit, implement and review the Rounds vertical slice, add unit/integration and Playwright coverage, diagnose local failures, run quality gates, and assemble the final submission documents. The human owner retained the product decisions, safety constraints, cost and deployment authorization, review of changes, and final submission decision.

## How GPT-5.6 is used

GPT-5.6 Sol is used only in Live Mode and only for semantic interpretation of the learner's free-text response. It identifies recognized and missing concepts, flags unsafe assumptions and unsupported claims, selects only supplied evidence IDs, writes short feedback, and nominates missed concepts for review.

GPT-5.6 does not create the patient, diagnosis, evidence, branch, risk score, final review-card prompt/answer, FSRS rating, or due date. The request uses the Responses API with `store: false`, low reasoning effort, a strict JSON Schema, and a bounded output. The response must then pass Zod and current-phase allowlist validation. Unknown IDs, overlapping categories, invalid evidence, refusal, timeout, malformed JSON, or schema failure are rejected before they can affect the case.

The Live adapter and failure boundaries are covered by deterministic tests. A budget-controlled real GPT-5.6 smoke was attempted on July 22, 2026. In both the original run and one retry, the initial phase returned the expected Live mode, `gpt-5.6-sol` model, and structured schema; the next phase produced an evidence reference outside the current-phase boundary and was rejected. This demonstrates the fail-closed boundary, but it is **not** a successful end-to-end Live verification.

## Challenges

The hardest design problem was deciding what the model should not control. A free-text experience needs semantic interpretation, but medical case truth, evidence, safety branching, and scheduling cannot be open-ended. We solved this with a narrow structured model contract followed by an independent deterministic allowlist boundary.

The second challenge was preserving a useful demo when credentials or the upstream model are unavailable. Fallback Mode had to complete the same learning loop while remaining visibly and technically distinct from Live Mode. The third challenge was keeping the experience fast, bilingual, keyboard-friendly, and readable on both Desktop and Mobile without expanding into a broad i18n rewrite.

## Accomplishments

- Completed the full miss-to-future-practice loop in one short synthetic case.
- Kept all clinical state, evidence, branching, risk, and FSRS decisions deterministic.
- Added strict Structured Outputs plus Zod and phase-specific allowlist validation.
- Added transparent, no-API Fallback Mode with no silent Live substitution.
- Added English and Japanese flows verified on Desktop and Mobile.
- Passed 58 Vitest files / 274 tests, four Rounds Playwright runs, a 24/24 deterministic medical benchmark, strict typecheck, lint, and production build at implementation commit `d1b1f9d`.

## What is next

Before public judging, we will diagnose the Live safety-pause boundary failure without weakening its allowlist, then rerun one budget-controlled synthetic smoke only after the cause is covered by tests. We will deploy the verified implementation, intentionally change Sites from owner-only to public, and smoke-test the public URL on Desktop and Mobile. We will also upload the narrated demo video and publish or privately share the exact verified source commit.

Product follow-up would connect approved public-demo candidates to a signed-in learner's durable review queue with explicit consent, add more synthetic cases only after evidence review, and evaluate learning outcomes. It would not use real patient information or replace clinical judgment.

## Testing instructions

### Fastest path: verified Fallback Mode

```bash
nvm use
npm ci
npm run dev
```

Open `http://localhost:3000/rounds`, keep Fallback Mode selected, and choose **Start a Round**. Use **Load demo response** to move through each phase. In the after-action review, approve at least one candidate and select **Add approved to FSRS**. Confirm **Scheduled for future review**. Repeat after switching to Japanese if desired. No Supabase or OpenAI credential is required.

### Automated verification

```bash
npm run typecheck
npm run lint
npm run test
npm run benchmark:medical
npm run test:e2e:rounds
npm run build
git diff --check
```

Expected results: 58 Vitest files / 274 tests, medical benchmark 24/24, and four Playwright runs covering English and Japanese on Desktop and Mobile.

### Optional Live Mode

Live Mode requires server-only `OPENAI_API_KEY`, `ROUNDS_LIVE_ENABLED=true`, and optionally `ROUNDS_OPENAI_MODEL=gpt-5.6-sol`. Do not expose the key through `NEXT_PUBLIC_*`. Because the July 22 Live smoke did not complete all five phases, use Fallback Mode for reproducible judging until a later verification record explicitly passes.

## Build Week new-work disclosure

The official baseline immediately before the Submission Period is `8c9600b`. The full Submission Period change range for this implementation is `8c9600b..d1b1f9d`.

`490bdae` was created during the Submission Period. It is not a pre-Build Week baseline; it is only the last milestone before Rounds-specific work. Submission Period work between `8c9600b` and `490bdae` added product events, onboarding, medical taxonomy and routing, additional learning-object types, generation versioning and a medical benchmark, beta-readiness checks, and grounded recall repair.

The five Rounds-specific commits are `ce7eb1f`, `2eba31b`, `dd378a1`, `daded7c`, and `d1b1f9d`. The inclusive Git range is `ce7eb1f^..d1b1f9d`; the equivalent Rounds diff against its immediate pre-Rounds milestone is `490bdae..d1b1f9d`. That slice added the account-free synthetic case, GPT-5.6 structured evaluation adapter, deterministic validation and branching, verified fallback, after-action review, approved-only browser-local FSRS preview, submission materials, English-first UI, and bilingual English/Japanese support.

Work already present at or before `8c9600b`, including the core private PDF, provenance, approval, and FSRS foundation, is disclosed as pre-period work.
