# P6-P1-05 Versioning and Medical Benchmark verification

検証日: 2026-07-14

## Scope

- `generation-provenance-v2`の最小snapshot、既存v1の読み取り互換、保存後不変性
- 4形式のPrompt registryとtemplate SHA-256 hash
- `medical-generation-benchmark-v1`の決定論的fake provider回帰

新しいtable/columnは追加していない。`learning_objects.generation_provenance`の既存JSONB制約を拡張するMigration 1本だけを追加した。既存のowner RLS・Storage policyを変更していない。

## Version snapshot

各新規生成objectは、生成時にserver側で次をsnapshotする。

- provider、model
- prompt key/version/template hash
- router version、taxonomy version、route decision ID
- Learning Object schema version、Grounding version、generation status

`generated_at`は既存の`learning_objects.generated_at`列に保存する。Prompt全文、PDF本文、問題・解答、ユーザー回答、API key/tokenは履歴用に保存しない。既存v1 snapshotは変更せず読み取り可能であり、v2 snapshotは保存後の更新をDB triggerで拒否する。再生成は既存問題を上書きせず、従来どおり`needs_review`のcandidateを追加する。

アプリの生成・再生成API request schemaはversion値を受け取らず、serverがOpenAI adapter、Router、taxonomy registryから値を組み立てる。これはユーザー画面から任意のversionを送信する経路を作らない最小設計である。

## Prompt registry

| Prompt key | Question type | Output schema |
| --- | --- | --- |
| `atomic-qa-v1` | `atomic_qa` | `learning-object-v1` |
| `cloze-v1` | `cloze` | `learning-object-v1` |
| `cause-effect-v1` | `cause_effect` | `cause-effect-v1` |
| `compare-contrast-v1` | `compare_contrast` | `compare-contrast-v1` |

Unit Testはregistryのtemplate SHA-256、4形式snapshot、registry外のhash/schemaの拒否、v1互換、Migrationの不変triggerを確認する。

## Medical regression benchmark

- Version: `medical-generation-benchmark-v1`
- Provider: in-process deterministic fake provider（外部API呼出なし）
- Cases: 24
- Result: 24 passed / 0 failed
- `route_accuracy`: 1.0
- `fallback_accuracy`: 1.0
- `schema_validity_rate`: 1.0
- `grounding_pass_rate`: 1.0

対象はAtomic Q&A、Cloze、Cause→Effect、Effect→Cause、3つのCompare mode、因果根拠不足・association-only・因果方向曖昧・比較対象/軸不足のAtomic fallback、answer leak、source不足、duplicate、generic modeである。心血管、呼吸、腎尿路、内分泌代謝、神経、消化器、生理、病理、薬理を含む。baselineは集計とcase IDごとのpass/failure codeだけであり、教材本文、Prompt全文、生成長文を含まない。

実行コマンド:

```bash
npm run benchmark:medical
```

失敗時は標準出力に`case_id`と`failure_codes`を出力する。

## Fresh Migration

`npx supabase db reset`相当を2026-07-14に実行し、初期schemaからP6-P1-05までの全Migrationが正常に適用された。`20260714240000_phase6_minimal_generation_versioning.sql`も成功した。seed fileが存在しないためSupabase CLIは`supabase/seed.sql`未検出のwarningを表示するが、Migration失敗ではない。

## Quality gates

- `npx supabase db reset`: 成功（P6-P1-05を含む全Migration）
- `npm run benchmark:medical`: 成功（24 cases, 24 passed, 0 failed）
- `npm run verify:p6-p1-01:local`: 成功
- `npm run verify:p6-p1-02:local`: 成功
- `npm run verify:p6-p1-03:local`: 成功
- `npm run verify:p6-p1-04:local`: 成功
- `npm run typecheck`: 成功
- `npm run lint`: 成功
- `npm run test`: 成功（50 files, 236 tests）
- `npm run build`: 成功

最終の`git diff --check`とGit状態はコミット直前に確認する。

## Not verified

- 実OpenAI credential/modelでの生成品質・provider/model snapshot
- Browser E2E
- production Supabase環境

外部APIを通常test/build/benchmarkでは呼び出していない。
