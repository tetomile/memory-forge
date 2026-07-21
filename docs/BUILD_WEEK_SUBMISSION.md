# Memory Forge: Rounds — Build Week submission

更新日: 2026-07-21

## Submission summary

**Memory Forge: Rounds turns clinical misses into source-grounded future practice.**

医学生は症例中に「何を見落としたか」を把握しても、その見落としが後日の想起練習へつながらないことが多い。Roundsは自由回答の意味を評価して症例を分岐させ、症例終了後に見落としを根拠付き復習候補へ変換する。利用者が承認した候補だけがFSRSで将来の復習予定を得る。

中心メッセージは **“Every mistake becomes future practice.”** である。

## The public demo

公開デモはログインもPDFアップロードも要求しない。

```text
Start a Round
  → synthetic acute chest pain case
  → free-text clinical reasoning
  → GPT-5.6 structured semantic evaluation
  → recognized / missed / unsafe / unsupported
  → deterministic branch and evidence
  → after-action review
  → 1–3 grounded review candidates
  → Approve / Edit / Reject
  → approved-only FSRS scheduling
  → “Scheduled for future review”
```

Live ModeはGPT-5.6 Solを使用する。APIが利用できない場合は、同じ症例を検証済みの決定論的Fallback Modeで最後まで完走できる。画面は現在のmodeを常に明示し、FallbackをLiveと偽らない。

## Commit boundary and what was new

Submission Period開始直前の公式baselineは`8c9600b`である。このcommit以前に存在した機能は期間前の作業として扱う。現在の実装`d1b1f9d`までのSubmission Period全体の差分は`8c9600b..d1b1f9d`である。

`490bdae`はSubmission Period中に作成されたcommitであり、Build Week前のbaselineではない。これはRounds固有作業の直前にある内部milestoneとしてのみ使用する。`8c9600b`より後、`490bdae`までに、Product Events、Onboarding、医学taxonomyと問題形式router、Cause/EffectとCompare/Contrast、生成versioningと医学benchmark、beta readiness検証、Grounded Recall Repairが追加された。

Rounds固有commitは次の5件である。

1. `ce7eb1f` — Rounds MVP scope lock
2. `2eba31b` — Rounds end-to-end implementation
3. `dd378a1` — Rounds submission package
4. `daded7c` — English-first Rounds demo
5. `d1b1f9d` — bilingual English/Japanese Rounds demo

Gitのinclusive range表記では`ce7eb1f^..d1b1f9d`、直前milestoneとの実差分では`490bdae..d1b1f9d`に相当する。Rounds固有で追加したのは次の縦断体験である。

- 未認証で開始できるRounds専用公開体験
- 合成症例と短い固定根拠データ
- GPT-5.6 Responses APIのstrict Structured Outputs adapter
- Zodとphase allowlistによる二段階の出力境界
- 回答内容に応じた決定論的なphase、branch、risk
- verified Fallback provider
- After-action reviewと根拠付き復習候補
- Approve / Edit / Rejectと、approved-onlyのFSRS予定化
- Desktop / Mobileの公開デモE2E

既存の認証済みPDF、RLS、review log、Daily Prescriptionは変更していない。公開デモの候補と予定はブラウザsession内だけに置き、アカウントへ永続化したと表示しない。

## Submission delivery status

- README、Devpost本文、動画台本は英語で用意する。
- 公開デモURLは`https://memory-forge-learning.irukyu36.chatgpt.site/rounds`、動画URLは`https://youtu.be/iciAMPHXoR0`、source repositoryは`https://github.com/tetomile/memory-forge`である。
- Sitesで現在配備済みなのは`75d83e6`のversion 4で、accessはpublicである。このcommitは`d1b1f9d`のbilingual Rounds実装を含む。
- 公開URLのFallback ModeはEnglish/Japanese × Desktop/Mobileで完走した。配備直後のDesktop English初回のみhydration前clickでtimeoutし、同一testの1回の再実行は4.8秒で成功した。
- 実GPT-5.6 Live smokeは2026-07-22に2 session（original + 1 retry）を試行した。両方ともinitial phaseはLive/`gpt-5.6-sol`/strict schemaで成功したが、`safety-pause`で`invalid_evidence_boundary`としてfail closedした。5 phase完走ではないため成功扱いにしない。
- 最終動画は[DEMO_VIDEO_SCRIPT.md](DEMO_VIDEO_SCRIPT.md)の英語音声付き2分40秒以内の台本を正とする。

## Architecture and trust boundary

### GPT-5.6 responsibilities

- 自由回答の意味理解
- recognized / missing concepts
- unsafe assumptions / unsupported claims
- allowlist内のevidence候補との対応
- 短い個別feedback
- 見落としに基づく復習候補の提案

### Deterministic responsibilities

- 症例phase、branch、risk、次の質問
- concept / action / evidence IDのallowlist
- 候補の根拠と固定prompt/answer template
- Approve / Edit / Reject状態
- FSRS登録条件と初回予定
- timeout、rate limit、retry、mode表示

モデルは診断、患者状態、根拠資料、分岐先、risk、FSRS dueを自由生成しない。出力はstrict JSON Schemaを通過した後もZodと現在phaseのallowlistで再検証する。未知ID、重複分類、根拠不一致、refusal、timeout、不正JSONは分岐に使わず安全に失敗させる。

## Three-minute demo script

### 0:00–0:20 — Promise

`/rounds`を開き、次を伝える。

> Every mistake becomes future practice. This is not a medical chatbot. It is a clinical reasoning loop that turns a miss into grounded future recall.

合成症例、Educational use only、個人情報を入力しない注意と、Live / Fallback表示を指す。

### 0:20–1:35 — Let the answer change the case

`Start a Round`を選び、最初の回答では意図的にACSだけへ寄せる。

> ACS is possible. I would obtain an ECG first.

`recognized`にACS/ECG、`missed`にaortic dissectionとpulse/BP differenceが出ること、Safety pauseへ分岐したこと、固定根拠が表示されることを示す。

次にdissectionを再考する。

> Reconsider aortic dissection and order CT angiography before committing to ACS therapy.

回答が変わると、次の質問とrisk meterが決定論的に変わる点を示す。その後はCTA、anti-impulse beta blockade、urgent aortic surgeryまで簡潔に進める。

### 1:35–2:35 — Turn the miss into practice

After-action reviewで、症例全体のrecognized / missed / unsafeを確認する。見落としから作られた候補の元根拠を開き、1件をEditしてApproveし、別候補があればRejectする。

`Add approved to FSRS`を選び、未承認候補は入らず、承認済みだけが`Scheduled for future review`になることを示す。

### 2:35–3:00 — Close the loop

予定日時とFSRS stateを指し、次で締める。

> The conversation is over. The learning loop is not. Every mistake becomes future practice.

## Clinical evidence and safety

症例は実在患者を使わない合成教材で、aortic dissectionとacute coronary syndromeを識別する5 phase以内の体験である。根拠ID、短いeducational excerpt、外部guideline URLはversioned fixtureで管理する。存在しない根拠IDは表示できない。

- Educational use only。患者固有の医学的助言ではない。
- 医学的正確性を保証すると主張しない。
- 個人情報・実患者情報を入力しないよう常時表示する。
- API keyはserver-onlyで、raw回答をlog、Product Event、外部analyticsへ送らない。
- AI候補は利用者の承認前にFSRSへ入らない。

## Reliability and cost

Live Modeは`gpt-5.6-sol`、`reasoning.effort: low`、`store: false`、900 output tokens上限、20秒timeout、sessionあたり10回/15分のrate limitを使用する。1 phaseを入力約2,000、出力最大900 tokensで保守的に見積もると約`$0.037`、5 phaseで約`$0.185`、全5 phaseを1回ずつretryしても約`$0.37`である。通常のunit、integration、E2Eはすべてfixtureで、外部API費用は$0。

OpenAI API keyがない、Liveがdisabled、timeout、refusal、schema不正の場合は安全なエラーを表示する。利用者はretryまたは明示されたFallback Modeへの切替を選べる。

## Run and verify

```bash
nvm use
npm ci
npm run typecheck
npm run lint
npm run test
npm run test:e2e:rounds
npm run benchmark:medical
npm run build
```

Fresh databaseと既存の認証導線も含める場合は、ローカルDockerで次を実行する。

```bash
npx supabase start
npx supabase db reset
npm run test:e2e:local
```

Live Modeにはサーバー側だけで`OPENAI_API_KEY`、`ROUNDS_LIVE_ENABLED=true`、任意で`ROUNDS_OPENAI_MODEL=gpt-5.6-sol`を設定する。API keyを`NEXT_PUBLIC_*`へ設定してはならない。

詳細結果は[ROUNDS_VERIFICATION.md](ROUNDS_VERIFICATION.md)に記録する。
