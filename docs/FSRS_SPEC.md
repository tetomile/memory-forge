# FSRS specification

## Principle

復習間隔は`ts-fsrs` 5.4.1（MIT、FSRS v6）を使用する。導入時に公式README、実パッケージの型、licenseを確認済み。独自SM-2や固定1/3/7日を実装しない。adapterでは`enable_fuzz: false`とし、同じstate・rating・時刻のtestを決定論的にする。

## Persistence

各カードについて `fsrs_state`, `difficulty`, `stability`, `retrievability`, `due_at`, `last_reviewed_at`, `scheduled_days`, `elapsed_days`, `learning_steps`, `reps`, `lapses`, `fsrs_version` を永続化する。ライブラリのCard型との双方向変換を単一adapterに集約し、丸めやtimezone変換をUIへ漏らさない。

## Rating flow

- Again: 想起できない、または大きな誤り
- Hard: 強く迷った、または重要部分が不足
- Good: 正しく想起
- Easy: すぐ確信を持って正しく想起

AI判定はフィードバックであり、FSRS ratingを確定しない。ユーザーが4段階を選んだ時だけ、1 transactionでreview log追記とreview state更新を行う。二重送信はidempotency keyで防ぐ。

## Queue ordering

選択対象はFSRS dueが基本。期限超過、重要度、試験日、Again回数、回答時間、ヒント、一日の時間は出題順にのみ使う。difficulty/stabilityを独自補正で直接改変しない。queue scorerは純粋関数としてunit testする。

## Transaction and access

review state更新、review log追記、session item完了、session集計は`record_study_review`の1 transactionで行う。authenticatedユーザーの直接insert/update policyは削除し、RPC内で`auth.uid()`、session、item、Learning Object所有権を再確認する。同一idempotency keyの再送は既存logの結果を返し、二重更新しない。
