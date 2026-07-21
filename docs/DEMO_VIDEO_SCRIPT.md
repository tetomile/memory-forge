# Memory Forge: Rounds — narrated demo script

- Target runtime: **2:35**
- Hard limit: **2:40**
- Language: **English**
- Audio: **Required — record clear spoken narration; captions alone are not sufficient**

## Recording setup

- Record the verified Fallback Mode. The July 22 real GPT-5.6 smoke did not complete all five phases, so it does not authorize a Live demo claim.
- Keep the mode badge visible and never describe Fallback output as a Live response.
- Use a 1440×900 or 1920×1080 browser window at 100% zoom.
- Preload `/rounds`, the relevant source files, and the final test summary before recording.
- Enable microphone recording, minimize background noise, and verify the exported file contains audible speech before uploading.
- Use the built-in **Load demo response** action to keep timing repeatable.

## Timed script

### 0:00–0:16 — Promise and safety

**On screen:** Open `/rounds`. Point to the mode badge and the synthetic-case / educational-use notice. Select **Start a Round**.

**Narration:**

> Every mistake becomes future practice. Memory Forge: Rounds is not a medical chatbot. It is a clinical-reasoning loop that turns a miss into grounded future recall. This is a synthetic educational case, and this recording uses the clearly labeled, no-API Fallback Mode.

### 0:16–0:52 — Let a miss change the case

**On screen:** Load the first demo response and commit it. Highlight Recognized, Missing, the evidence card, and **Continue · Safety pause**.

**Narration:**

> I start with acute coronary syndrome and an ECG, but I miss aortic dissection and pulse or blood-pressure differences. The evaluator separates what I recognized from what I missed. Then deterministic code validates every concept and evidence ID, increases the risk signal, and sends me to a safety pause. The model never chooses the patient state or invents the evidence.

### 0:52–1:18 — Adapt the reasoning

**On screen:** Continue. Load the next responses, briefly show the changed phase title and fixed evidence, and move through CTA, anti-impulse treatment, and urgent surgical handoff.

**Narration:**

> I reconsider dissection, request CT angiography, begin anti-impulse management, and prepare an urgent aortic-surgery handoff. My free-text reasoning changes the evaluation, while the next question, safety branch, evidence, and risk calculation remain controlled by versioned application code.

### 1:18–1:53 — Turn the miss into practice

**On screen:** Complete the Round. Expand a candidate's evidence, edit if timing allows, approve one candidate, reject another if present, and select **Add approved to FSRS**. Show **Scheduled for future review**.

**Narration:**

> The after-action review keeps the whole trace: recognized, missed, unsafe, and unsupported. A miss becomes a grounded review candidate, but AI cannot schedule it. I can edit, approve, or reject. Only this approved item reaches the existing FSRS adapter, which creates a browser-local future-review preview. The conversation ends; the learning loop continues.

### 1:53–2:19 — Show the GPT-5.6 boundary

**On screen:** Show `features/rounds/provider.ts` beside `features/rounds/engine.ts`, or use the responsibility table in the README.

**Narration:**

> In Live Mode, GPT-5.6 Sol handles only semantic interpretation: recognized and missing concepts, unsafe or unsupported claims, short feedback, and review suggestions. Strict Structured Outputs, Zod, and a phase allowlist reject invalid results. Deterministic code owns the case, evidence, branch, risk, final review content, approval gate, and FSRS due date. Our real smoke reached Live GPT-5.6, then correctly failed closed on an out-of-bound evidence reference, so I do not claim this Fallback run is Live.

### 2:19–2:32 — How Codex was used

**On screen:** Show the commit-boundary section and a compact successful test summary.

**Narration:**

> I used Codex to audit the repository and Git boundary, lock the MVP, implement and review the vertical slice, build deterministic and browser tests, diagnose failures, and prepare this submission. Product, safety, cost, and deployment decisions stayed under human control.

### 2:32–2:35 — Close

**On screen:** Return to the scheduled review card and tagline.

**Narration:**

> Every mistake becomes future practice.

## Timing and audio checklist

- Exported runtime is 2:40 or less; target 2:35 leaves a five-second buffer.
- Spoken narration is present from the opening through the closing line.
- Voice is audible on both headphones and laptop speakers.
- Captions match the narration and do not replace the audio track.
- No API keys, environment values, private URLs, notifications, or patient information appear on screen.
- The visible mode matches the narration.
- The uploaded video URL replaces `[PLACEHOLDER: DEMO_VIDEO_URL]` in README and Devpost copy.
