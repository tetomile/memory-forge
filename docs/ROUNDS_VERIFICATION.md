# Memory Forge: Rounds verification

検証日: 2026-07-19（Asia/Tokyo）

## Environment

- Node.js: 24.14.0（`.nvmrc`）
- Docker Desktop: 4.81.0
- Docker Engine: 29.6.1
- Supabase CLI: 2.109.1（project devDependencyを`npx supabase`で使用）
- Database: local Supabase only
- OpenAI API: credential未設定、実呼び出しなし
- External API cost: $0

## Implementation boundary

- 合成症例1件、最大5 phase
- 公開・未認証でFallback Modeを完走可能
- Live Modeは明示enableとserver-only API keyの両方がある場合だけ選択可能
- Structured OutputはJSON Schema、Zod、phase allowlistで検証
- phase / branch / risk / evidence validity / review approval / FSRS schedulingは決定論的
- 公開デモの候補・予定はsession storageのみ。認証済みDBへ保存したと偽装しない
- Supabase schema、RLS、Storage policyへのRounds固有変更なし

## Automated verification

| Gate | Result |
| --- | --- |
| Fresh local Supabase reset | Success — 21 migrations applied from zero |
| Unit / integration | Success — 58 files, 272 tests |
| Rounds dedicated Playwright | Success — Desktop + Mobile, 2/2 |
| Full local Playwright | Success — existing beta flow + Rounds on Desktop + Mobile, 4/4 |
| TypeScript strict typecheck | Success |
| ESLint | Success |
| Production build | Success — `/api/rounds/evaluate` and `/rounds` emitted |
| Medical regression benchmark | Success — 24/24 |
| `git diff --check` | Success for implementation commit |

Playwrightは次を完走した。

1. 未認証で`/rounds`を開く
2. Fallback Modeを明示確認して開始
3. 自由回答を5 phase入力
4. missedによるSafety pause分岐
5. recognized / missedと根拠表示
6. After-action review
7. 候補をApprove
8. approved-onlyで既存FSRS adapterを実行
9. `Scheduled for future review`を確認
10. Desktop / Mobile双方で横スクロールなし

Unit / integrationでは、strict response request、invalid outputのfail-closed、未知evidence ID拒否、review candidateの根拠照合、決定論的branch/risk、rate limit、approved-only FSRS schedulingを検証した。通常テストとE2EはOpenAI APIを呼ばない。

## External verification

### GPT-5.6 Live Mode

未検証。ローカル環境に`OPENAI_API_KEY`がないため、成功扱いにしていない。実行前にAPI Projectの残予算と上限を確認し、短い5 phase 1回だけでsmokeする。上限見積は通常5 phaseで約`$0.185`、各phaseを1回retryした場合でも約`$0.37`。

### ChatGPT Sites

既存Sites projectはactiveだが、検証時点の公開中versionはBuild Week変更前である。新versionのdeployと公開URL smokeは未実施として扱う。

OpenAIの2026-07-18更新の案内では、Sitesは有料plan向けpublic betaで、plan別上限までusage includedとされる。上限到達時は新規作成や高usage Siteの公開継続が制限され得る。正確なplan別上限はSites画面で確認する必要があるため、deploy前に現在のworkspace表示を確認する。

参照: [Creating and managing ChatGPT Sites](https://help.openai.com/en/articles/20001339)

## Final judgment

- **Local demo:** Go
- **Fallback Mode:** Go
- **Live Mode:** Conditional — real GPT-5.6 smoke未検証
- **Production/public demo:** Conditional — new Sites version deployとpublic smoke未検証

コードはproduction build可能で、公開デモの主要体験はDesktop / Mobileで再現できる。実OpenAIと新しい公開deploymentを未実行のまま「完全検証済み」とはしない。
