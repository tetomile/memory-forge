# FSRS specification

## Principle

復習間隔は保守されているTypeScript対応FSRSライブラリをPhase 5導入時に選定し、導入時点のAPI・型・license・更新状況を公式情報と実パッケージで再確認する。独自SM-2や固定1/3/7日を実装しない。

## Persistence

各カードについて `fsrs_state`, `difficulty`, `stability`, `retrievability`, `due_at`, `last_reviewed_at`, `scheduled_days`, `elapsed_days`, `reps`, `lapses` を永続化する。ライブラリのCard型との双方向変換を単一adapterに集約し、丸めやtimezone変換をUIへ漏らさない。

## Rating flow

- Again: 想起できない、または大きな誤り
- Hard: 強く迷った、または重要部分が不足
- Good: 正しく想起
- Easy: すぐ確信を持って正しく想起

AI判定はフィードバックであり、FSRS ratingを確定しない。ユーザーが4段階を選んだ時だけ、1 transactionでreview log追記とreview state更新を行う。二重送信はidempotency keyで防ぐ。

## Queue ordering

選択対象はFSRS dueが基本。期限超過、重要度、試験日、Again回数、回答時間、ヒント、一日の時間は出題順にのみ使う。difficulty/stabilityを独自補正で直接改変しない。queue scorerは純粋関数としてunit testする。
