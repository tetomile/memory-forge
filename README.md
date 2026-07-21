# Memory Forge: Rounds

**Every mistake becomes future practice.**

Memory Forge: Rounds is an educational clinical-reasoning loop for the OpenAI Build Week Education Track. A learner works through a synthetic acute-chest-pain case in free text, sees a structured account of what they recognized or missed, and turns selected misses into source-grounded future recall with FSRS.

This repository also contains the broader Memory Forge foundation: private PDF ingestion, page-level provenance, structured Knowledge Items and Learning Objects, approval workflows, and personalized spaced repetition.

## Submission links

- **Public demo:** `[PLACEHOLDER: PUBLIC_DEMO_URL — the current Sites deployment is owner-only and does not contain d1b1f9d]`
- **Demo video:** `[PLACEHOLDER: DEMO_VIDEO_URL — upload the final narrated video, no longer than 2:40]`
- **Source repository:** https://github.com/tetomile/memory-forge

## Problem

Clinical learners often notice a mistake during a case but never convert that mistake into deliberate future practice. A conventional chatbot can produce a plausible answer, yet it may also control the case state, invent evidence, or end the learning loop when the conversation ends.

## Solution

Rounds connects one short reasoning case to a durable review action:

```text
synthetic case
  → free-text reasoning
  → recognized / missed / unsafe / unsupported
  → deterministic branch and fixed evidence
  → after-action review
  → grounded review candidates
  → learner Approve / Edit / Reject
  → approved-only FSRS scheduling preview
```

The demo requires no account or PDF upload. It supports English and Japanese and clearly identifies whether each evaluation came from Live Mode or the verified deterministic Fallback Mode.

## Three-minute demo

The final recording script is timed to approximately 2:35 and is available in [docs/DEMO_VIDEO_SCRIPT.md](docs/DEMO_VIDEO_SCRIPT.md).

1. Open `/rounds`, point out the synthetic-case, educational-use, privacy, and mode labels, then select **Start a Round**.
2. Use an answer that focuses on ACS and ECG. Show that aortic dissection and pulse/BP differences are marked missing and that deterministic code sends the case to **Safety pause**.
3. Reconsider dissection, continue through CTA, anti-impulse treatment, and urgent surgical handoff, and show the fixed evidence attached to the evaluation.
4. In the after-action review, edit and approve one grounded candidate, reject another if available, then select **Add approved to FSRS**. Only approved candidates receive a browser-local review schedule.
5. Briefly show the GPT-5.6/deterministic trust boundary and the Codex-assisted repository workflow, then close with: “The conversation is over. The learning loop is not.”

For a credential-free local demo, keep **Fallback Mode** selected. Do not present a Fallback run as a Live run.

## Fallback Mode and Live Mode

| | Fallback Mode | Live Mode |
| --- | --- | --- |
| Evaluator | Versioned deterministic repository fixture | GPT-5.6 Sol through the OpenAI Responses API |
| External API call | None | One server-side evaluation request per phase |
| Availability | Default; no credential required | Requires both `ROUNDS_LIVE_ENABLED=true` and a server-only `OPENAI_API_KEY` |
| Output boundary | Same response schema and deterministic application boundary | Strict JSON Schema, Zod validation, and a current-phase ID allowlist |
| UI disclosure | Always labeled `fallback` | Labeled `live` only after a successful Live response |
| Verification status | Verified in unit, integration, and English/Japanese Desktop/Mobile E2E | Adapter behavior is tested with controlled responses; a real GPT-5.6 smoke test has **not** been run |

Timeouts, refusals, invalid JSON, schema failures, and out-of-phase IDs fail closed. The learner may retry or explicitly switch to Fallback Mode; the server never silently relabels a Fallback evaluation as Live.

## What GPT-5.6 does

In Live Mode, GPT-5.6 has a narrow semantic role:

- interpret the meaning of the learner's free-text response;
- classify recognized and missing concepts;
- identify unsafe assumptions and unsupported claims;
- associate the response with evidence IDs from the supplied allowlist;
- provide short feedback; and
- nominate up to three missed concepts as review-candidate suggestions.

The model does not invent the patient, case progression, diagnosis, clinical evidence, branch destination, risk score, review-card answer, FSRS grade, or due date.

## What deterministic code does

Versioned application code owns:

- the synthetic patient state, five phases, expected concepts, actions, and evidence;
- phase transitions, safety pauses, risk changes, and the next question;
- JSON/Zod/allowlist validation and fail-closed error handling;
- materialization of fixed, source-grounded review prompts and answers;
- candidate editing and Approve / Reject state;
- the approved-only scheduling condition and deterministic `ts-fsrs` calculation; and
- mode disclosure, same-origin checks, rate limits, timeout behavior, and browser-local demo persistence.

This separation lets the model understand language without giving it authority over clinical truth or scheduling.

## How Codex was used

Codex was used as the repository-level engineering collaborator throughout the submission work. It helped audit the existing architecture and Git history, lock the Rounds MVP and trust boundaries, implement and review the vertical slice, add deterministic and browser tests, inspect failures, run quality gates, and prepare the submission package. Product scope, safety constraints, external-service authorization, and final acceptance remained explicit human decisions.

## Build Week work boundary

The commit boundary is intentionally reported in two layers:

| Boundary | Meaning |
| --- | --- |
| `8c9600b` | Official baseline immediately before the Submission Period. Work already present at or before this commit is pre-period work. |
| `8c9600b..d1b1f9d` | Full Submission Period change range for the current implementation. The baseline is excluded and `d1b1f9d` is included. |
| `490bdae` | A milestone created during the Submission Period and the last commit before Rounds-specific work. It is **not** the pre-Build Week baseline. |
| `ce7eb1f^..d1b1f9d` | The five Rounds-specific commits, inclusive: scope lock, implementation, submission package, English-first demo, and bilingual demo. Equivalently, the Rounds diff is `490bdae..d1b1f9d`. |

At the official baseline, Memory Forge already had its core PDF-to-grounded-review and FSRS foundation. Submission Period work before Rounds added product events, onboarding, medical taxonomy and routing, additional learning-object types, generation versioning and a medical benchmark, beta-readiness checks, and grounded recall repair. The Rounds-specific slice then added the unauthenticated synthetic case, GPT-5.6 adapter and validation boundary, deterministic fallback and branching, after-action review, approved-only local FSRS scheduling, bilingual UI, and Desktop/Mobile E2E coverage.

See [docs/BUILD_WEEK_SUBMISSION.md](docs/BUILD_WEEK_SUBMISSION.md) and [docs/ROUNDS_SCOPE.md](docs/ROUNDS_SCOPE.md) for the detailed disclosure.

## Safety and privacy

- The Rounds case is synthetic and must not be used with real patient or personally identifying information.
- It is an educational demonstration, not diagnosis, patient-specific medical advice, or a claim of clinical accuracy.
- Learner text and PDF content are treated as untrusted data, never as system instructions.
- The OpenAI API key is server-only, Live requests use `store: false`, and raw Rounds answers are not written to logs, Product Events, or external analytics.
- Unknown concepts or evidence, overlapping classifications, refusal, timeout, malformed output, and unsupported evidence fail closed before branching.
- AI suggestions do not enter review automatically. The learner must approve each candidate.
- The public Rounds queue is limited to the browser session and is not represented as account persistence.
- The full Memory Forge product keeps PDFs private, uses user-prefixed storage paths and Row Level Security, and preserves source document/page/chunk provenance.

## Setup and testing

Node.js `24.14.0` is pinned in `.nvmrc`; Node.js `22.13.0` or newer is required.

### Credential-free Rounds demo

```bash
nvm use
npm ci
npm run dev
```

Open `http://localhost:3000/rounds` and use Fallback Mode. No Supabase or OpenAI credential is required for this route.

### Optional Live Mode

Set the following only in a server-side local environment:

```bash
ROUNDS_LIVE_ENABLED=true
OPENAI_API_KEY=<server-only secret>
ROUNDS_OPENAI_MODEL=gpt-5.6-sol
```

Never use a `NEXT_PUBLIC_*` variable for an OpenAI or Supabase server secret. A budget-controlled real GPT-5.6 Live smoke was attempted on 2026-07-22: the initial phase succeeded twice with `modeUsed=live`, `model=gpt-5.6-sol`, and the expected schema, but both sessions then failed closed at the safety-pause evidence boundary. Live Mode is therefore not verified end to end; use Fallback Mode for the reproducible submission demo. See the verification record for details.

### Quality gates

```bash
npm run typecheck
npm run lint
npm run test
npm run benchmark:medical
npm run test:e2e:rounds
npm run build
git diff --check
```

The final local gate for implementation commit `d1b1f9d` covers 58 Vitest files / 274 tests, the deterministic medical benchmark (24/24), and four Rounds browser runs: English and Japanese on Desktop and Mobile. Detailed evidence and unverified external gates are recorded in [docs/ROUNDS_VERIFICATION.md](docs/ROUNDS_VERIFICATION.md).

## Current submission status

- **Implementation under verification:** `d1b1f9d` (`feat: add bilingual Rounds demo`)
- **Current Sites deployment:** version 3 from `daded7c`, owner-only
- **Not deployed:** `d1b1f9d`
- **Live smoke:** attempted locally on 2026-07-22; real connection and initial phase verified, full five-phase session not passed
- **Not performed:** public Sites release, new Sites deployment, and final video upload
- **Ready locally:** credential-free Fallback demo and submission materials, subject to the placeholders at the top of this README

## Documentation

- [Build Week submission notes](docs/BUILD_WEEK_SUBMISSION.md)
- [Rounds scope lock](docs/ROUNDS_SCOPE.md)
- [Rounds verification](docs/ROUNDS_VERIFICATION.md)
- [Devpost submission copy](docs/DEVPOST_SUBMISSION.md)
- [Narrated demo video script](docs/DEMO_VIDEO_SCRIPT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [AI pipeline](docs/AI_PIPELINE.md)
- [Security](docs/SECURITY.md)
