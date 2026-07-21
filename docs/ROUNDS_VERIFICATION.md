# Memory Forge: Rounds verification

検証日: 2026-07-22（Asia/Tokyo）

## Verified target

- Application implementation: `d1b1f9d` — `feat: add bilingual Rounds demo`
- Locales: English / Japanese
- Browser projects: Desktop Chrome / Mobile iPhone 13 viewport on Chromium
- Node.js: 24.14.0（`.nvmrc`）
- OpenAI API: server-only local credentialで実smokeを試行。合成症例のみ、計4 request。credentialは未追跡
- External API cost: exact usage/costはアプリlogへ記録せず、OpenAI usage dashboardでの確認待ち
- Submission-material changes only; runtime implementationは`d1b1f9d`から変更していない

## Implementation boundary

- 実在患者情報を含まない合成症例1件、最大5 phase
- 公開・未認証でFallback Modeを完走可能
- Live Modeは明示enableとserver-only API keyの両方がある場合だけ選択可能
- Live出力はstrict JSON Schema、Zod、現在phaseのallowlistで検証
- phase / branch / risk / evidence validity / review approval / FSRS schedulingは決定論的
- 公開デモの候補・予定はbrowser session内だけ。認証済みDBへ保存したと表示しない
- Supabase schema、RLS、Storage policyへのRounds固有変更なし

## Final local quality gate

| Gate | Result |
| --- | --- |
| `npm run typecheck` | Success |
| `npm run lint` | Success |
| `npm run test` | Success — 58 files, 274 tests |
| `npm run benchmark:medical` | Success — 24/24 |
| `npm run test:e2e:rounds` | Success — English/Japanese × Desktop/Mobile, 4/4 |
| `npm run build` | Success — `/api/rounds/evaluate` and `/rounds` emitted |
| `git diff --check` | Success |
| Tracked-file and Git-history secret scan | Success — no private-key or supported credential signatures found |

deterministicな最終quality gate自体は外部APIを呼ばない。これとは別に下記のLive smokeでOpenAI APIを計4回呼び出した。Sites deploy、Supabase reset、full beta E2Eは実行していない。Fresh local Supabase reset（21 migrations）と既存beta flowを含むfull local E2Eは2026-07-19の過去検証で成功しているが、今回の最終gateの再実行結果としては数えない。

## Rounds browser matrix

| Locale | Desktop | Mobile | Covered flow |
| --- | --- | --- | --- |
| English | Success | Success | Fallback disclosure → 5 free-text phases → Safety pause → AAR → Approve → approved-only FSRS preview |
| Japanese | Success | Success | Locale switch → same fixed case and Fallback path → AAR → Approve → approved-only FSRS preview |

4 runすべてで未認証`/rounds`、Fallback表示、合成症例の完走、将来復習への予定化、viewportの横スクロールなしを確認した。通常のunit / integration / E2EはOpenAI APIを呼ばない。

Unit / integrationでは、Responses API request shape、invalid outputのfail-closed、未知evidence ID拒否、review candidateの根拠照合、決定論的branch/risk、rate limit、approved-only FSRS schedulingを検証した。これらはadapterとapplication boundaryの検証であり、実GPT-5.6 responseのsmoke testではない。

## Commit boundary

- Submission Period開始直前の公式baseline: `8c9600b`
- Submission Period全体の実装差分: `8c9600b..d1b1f9d`
- `490bdae`: Submission Period内のRounds実装前baseline。Build Week前baselineではない
- Rounds固有commit: `ce7eb1f`、`2eba31b`、`dd378a1`、`daded7c`、`d1b1f9d`
- Rounds固有のinclusive commit range: `ce7eb1f^..d1b1f9d`
- Rounds固有のdiff range: `490bdae..d1b1f9d`

## External verification

### GPT-5.6 Live Mode

**Attempted on 2026-07-22; full-session smoke did not pass.** Server-only credentials and `ROUNDS_LIVE_ENABLED=true` were used locally for a synthetic English case with `gpt-5.6-sol`. Two budget-controlled sessions were attempted, with no raw answer, key, full prompt, or full response written to the verification log.

| Attempt | `initial-assessment` | `safety-pause` | Remaining phases |
| --- | --- | --- | --- |
| 1 | HTTP 200; `modeUsed=live`; `model=gpt-5.6-sol`; schema `round-evaluation-v1`; 6.4 s | HTTP 502; `invalid_evidence_boundary`; 7.9 s | Not run |
| 2 (single allowed retry) | HTTP 200; `modeUsed=live`; `model=gpt-5.6-sol`; schema `round-evaluation-v1`; 8.2 s | HTTP 502; `invalid_evidence_boundary`; 8.3 s | Not run |

確認できたのは実OpenAI接続、Live mode/model表示、strict structured responseの受理、最初のdeterministic safety branch、およびphase allowlistが境界外evidenceを拒否するfail-closed動作である。5 phase完走、後半phaseのsemantic quality/latency、production runtime behaviorは未検証で、Live成功扱いにしない。API requestは合計4回で停止した。正確なtoken usageとcostはアプリlogへ記録していないため、OpenAI usage dashboardでの確認が残る。smoke後、ローカルの`ROUNDS_LIVE_ENABLED`は`false`へ戻した。

再実施前に、secretを表示せずOpenAI側のusageを確認し、`safety-pause`で返された境界外evidenceの原因を再現可能なテストで特定する。修正する場合もcase truth、evidence allowlist、fail-closed validationを緩めない。

### ChatGPT Sites

- Current deployed version: **version 4**
- Deployed source commit: **`75d83e6d999edc66f52aa7259212ecfe3afb10ce`**
- Included Rounds implementation: **`d1b1f9d`**
- Access: **public**
- Public demo URL: https://memory-forge-learning.irukyu36.chatgpt.site/rounds
- New deploy in this submission-preparation pass: **success**
- Public-access smoke: **success — English/Japanese × Desktop/Mobile**

公開直後の4-test runではJapanese Desktop、English Mobile、Japanese Mobileが成功し、English Desktopの初回だけhydration前の`Start a Round` clickが反映されず20秒でtimeoutした。画面は正しい英語Fallback landingを表示し、同じEnglish Desktop testを1回だけ再実行すると4.8秒で全flowを完走した。最終的に4 matrixすべてで、未認証アクセス、言語表示、Fallback 5 phase、AAR、approval、FSRS previewを確認した。

### Source sharing and video

- GitHub repository: public, submission branch `main`
- Source URL: https://github.com/tetomile/memory-forge
- Final narrated video upload: success — public YouTube, 2:34.41, 1440×900, audible English narration
- Video URL: https://youtu.be/iciAMPHXoR0

## Final judgment

- **Local Fallback demo:** Go
- **English/Japanese Desktop/Mobile:** Go
- **Deterministic medical benchmark:** Go
- **GPT-5.6 Live Mode:** No-Go — real connection succeeded, but both attempts stopped at `safety-pause` with `invalid_evidence_boundary`
- **Public Sites demo:** Go
- **Final Devpost submission:** Go after the Devpost form is completed with the verified URLs and required Codex `/feedback` Session ID

ローカル提出パッケージは完成状態にできるが、未実施の外部gateを成功とは記録しない。
