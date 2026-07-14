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

## Daily prescription boundary (P6-04)

Daily PrescriptionはFSRSの代替schedulerではない。`daily_study_minutes`、試験日、importance、chapter coverage、Again/lapse、回答時間、既存`due_at`を使い、今日の順番・新規導入数・過負荷表示だけを決める。`difficulty`、`stability`、`retrievability`、`due_at`を処方処理で補正・更新しない。

処方から開始したsessionでも、FSRS更新は従来どおり`record_study_review`のrating transactionだけが担う。`study_prescription_items.completed_at`はsession itemがそのRPCを通じて完了した場合だけ同期される。7日forecastの新規分はFSRS未来simulationではなく、既存dueと安全な新規見積りに基づく近似である。

P6-P1-01 taxonomyは医学コースの`state === null`な新規候補のtie-breakerにだけ使う。confirmedまたはsafe deterministic backfillだけを有効とし、rejectedや未確認generation suggestionは無視する。taxonomyはreview state、difficulty、stability、retrievability、due、lapses、rating処理を更新しない。

P6-P1-03の`cause_effect`もAtomic/Clozeと同じCardとして扱う。type/direction/cause/effectは表示・回答対象の構造であり、Again/Hard/Good/Easy、`record_study_review`、ts-fsrs adapter、review state/log、due計算を分岐させない。Daily Prescriptionは実測がないCause/Effect新規項目に75秒の表示用初期見積りを使えるが、due/overdue優先とFSRS内部値は変更しない。

P6-P1-04の`compare_contrast`も同じCardとして扱う。mode、subjects、axes、structured pointsは出題/回答後表示だけに使い、Again/Hard/Good/Easy、`record_study_review`、ts-fsrs adapter、state/log/dueを分岐させない。Daily Prescriptionは実測のない新規Compare/Contrastへ90秒の表示用見積りを使えるが、overdue/due優先とFSRS内部値を変更しない。
