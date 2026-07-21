# Memory Forge: Rounds verification

検証日: 2026-07-21（Asia/Tokyo）

## Verified target

- Application implementation: `d1b1f9d` — `feat: add bilingual Rounds demo`
- Locales: English / Japanese
- Browser projects: Desktop Chrome / Mobile iPhone 13 viewport on Chromium
- Node.js: 24.14.0（`.nvmrc`）
- OpenAI API: credential未設定、実呼び出しなし
- External API cost: $0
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
| Tracked-file secret scan | Success — no private-key or supported credential signatures found |

この最終passでは外部APIを呼ばず、Sites deploy、GitHub push、Supabase reset、full beta E2Eは実行していない。Fresh local Supabase reset（21 migrations）と既存beta flowを含むfull local E2Eは2026-07-19の過去検証で成功しているが、今回の最終gateの再実行結果としては数えない。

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

**Not performed.** `OPENAI_API_KEY`を設定せず、OpenAI APIを呼び出していない。したがって実GPT-5.6のsemantic quality、latency、token usage、cost、production runtime behaviorは成功扱いにしない。

実施前に必要なもの:

1. OpenAI Projectの支払設定、残予算、budget alert、model rate limitを確認する。
2. `OPENAI_API_KEY`をserver-only secretとして設定し、`ROUNDS_LIVE_ENABLED=true`を明示する。
3. `gpt-5.6-sol`で合成症例1 sessionだけを実行し、5 phase、strict output、mode表示、timeout/error path、概算costを確認する。
4. raw回答、key、prompt全文、response全文を提出資料やlogへ記録しない。

### ChatGPT Sites

- Current deployed version: **version 3**
- Deployed source commit: **`daded7c`**
- Access: **owner-only**
- `d1b1f9d`: **not deployed**
- Public demo URL: `[PLACEHOLDER: PUBLIC_DEMO_URL]`
- New deploy in this submission-preparation pass: **not performed**
- Public-access smoke: **not performed**

owner-onlyのversion 3を一般公開済みデモとして扱わない。`d1b1f9d`の配備、公開範囲変更、公開URLのDesktop/Mobile smokeが完了するまでproduction/public demoは未検証である。

### Source sharing and video

- GitHub repository creation/push: not performed
- Source URL: `[PLACEHOLDER: SOURCE_REPOSITORY_URL]`
- Final narrated video upload: not performed
- Video URL: `[PLACEHOLDER: DEMO_VIDEO_URL]`

## Final judgment

- **Local Fallback demo:** Go
- **English/Japanese Desktop/Mobile:** Go
- **Deterministic medical benchmark:** Go
- **GPT-5.6 Live Mode:** No-Go until a real smoke test succeeds
- **Public Sites demo:** No-Go until `d1b1f9d` is deployed, intentionally made public, and smoke-tested
- **Final Devpost submission:** No-Go while public demo, video, and source-sharing placeholders remain

ローカル提出パッケージは完成状態にできるが、未実施の外部gateを成功とは記録しない。
