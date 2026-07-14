# Decisions

## D-001 — Supabase is the system of record

要件がPostgreSQL/Auth/Storage/RLSを明示するため、SitesのD1/R2ではなくSupabaseを使う。`.openai/hosting.json`のD1/R2はnull。browser storageをユーザーデータの正としない。

## D-002 — Current Next-compatible Sites runtime

空workspaceの初期化規約に従い、Next.js 16互換のVinext starterを採用した。App Routerのroute/layout/component構造を維持し、Cloudflare Worker互換ESMを出力する。Node 22.13以上を必須とする。

## D-003 — Publishable key terminology

Supabaseの現行key modelに合わせ`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`を使う。legacy anon keyでも同じ公開境界だが、新規setupはpublishable keyを優先する。service roleはserver only。

## D-004 — Auth security

email/passwordをMVPの第一経路とし、`@supabase/ssr`を使う。proxyでtokenをrefreshし、RLSを認可の最終境界にする。未検証の`getSession()` userを認可に使わない。

## D-005 — Full relational MVP schema now

Phase 1で後続Phaseの主要tableと制約をmigrationへ含め、RLSの所有権連鎖を先に固定する。embeddingはMVPに不要なため追加しない。

## D-006 — FSRS library deferred until Phase 5

更新の速いlibrary APIを早期に凍結しない。永続化列とadapter境界だけを設計し、Phase 5開始時にTypeScript型、license、maintenance、公式usageを再確認して導入する。

## D-007 — PDF validation is defense in depth

Phase 1 UIで早期フィードバックを行うが、Phase 2のserver validationを必須とする。client validationだけで安全とみなさない。

## D-008 — Preserve physical pages before semantic chunks

Phase 2では1物理ページを1`document_chunks` rowとして保存し、`page_start = page_end`を保証する。空ページも削除しない。semantic chunkingはPhase 3で、元のpage provenanceを維持した別処理として追加する。

## D-009 — Use unpdf behind a server adapter

Cloudflare/Next server runtimeでページ配列を取得できる`unpdf`を採用し、アプリは`PdfTextExtractor` interfaceだけへ依存する。PDF本文は非信頼データであり、命令として解釈しない。

## D-010 — OCR is classification-only in Phase 2

全体文字数、textを持つページ比率、平均文字数からOCR必要を判定する。OCR実行や不完全なtextの公開は行わず、document/jobを`needs_review`にする。

## D-011 — Strict output plus independent grounding

Responses APIのstrict JSON Schema出力を使うが、それ自体を信頼境界にしない。Providerは`unknown`を返し、Zod、chunk ID、実page、実excerptをアプリ側で照合してから保存する。

## D-012 — One persisted batch per request

document_chunksを最大約12,000文字へ分割し、HTTP request 1回につき1batchだけ処理する。batch statusとinput hashを永続化し、失敗範囲だけ再試行する。

## D-013 — No embeddings in Phase 3

ベクトルDBやembedding列は追加しない。正規化タイトル、文字ngram、description、source excerpt、数値、肯定否定信号を交換可能なdetectorへ閉じ込める。将来のsemantic detectorへ置換可能にする。

## D-014 — Candidate, not verdict

複数PDF間の重複・矛盾はcandidate linkとして保存する。自動的に正しい項目を決めず、未確認項目を`needs_review`にする。ユーザー確認・編集済み項目はAI更新対象外にする。

## D-015 — Japanese medical students are the beachhead, not the data-model boundary

最初のclosed betaは、PDF教材を日常的に使う日本の医学部3〜6年生、とくに2〜12週間以内に試験を控える20〜50人に絞る。医学向けの価値仮説を優先するが、course/profile設計を医学専用に固定しない。看護、薬学、資格試験への拡張余地を保つ。

## D-016 — Trust and a daily action precede more question formats

Phase 6 P0では、問題形式の拡張より根拠品質、ユーザーの品質フィードバック、現実的な今日の学習処方を先に検証する。根拠が弱い問題を見栄えよく大量生成しても、学習価値として扱わない。

## D-017 — Compete on source-grounded retrieval, not general source chat

NotebookLMのようなsource-grounded理解ツールは補完的なベンチマークとみなす。一般チャット、要約、音声機能を再現するのではなく、根拠付き想起課題と復習・学習処方で差別化する。

## D-018 — Memly is the primary local comparison point

日本語、PDF、AI問題生成、FSRSだけでは差別化にならない。初回利用時に、ページ単位の根拠、知識タイプに合う問い、試験日と利用可能時間を考慮した今日の処方のいずれかを明確に示す。

## D-019 — The North Star is verified retained recall

North Star MetricはWeekly Verified Retained Recalls（WVRR）とする。カード生成数や閲覧時間ではなく、根拠品質を満たす承認済み問題について、回答前の想起、一定時間を空けた正答、Good/Easy評価を組み合わせて定義する。詳細は[METRICS.md](METRICS.md)を正とする。

## D-020 — No public marketplace before product-market evidence

著作権付きPDF、個人情報、品質責任、運用負担のため、初期Phaseで公開deck、ランキング、マーケットプレイスを導入しない。private-by-defaultの個人教材ループを検証してから判断する。

## D-021 — Exam constraints affect selection, not FSRS internals

試験日、重要度、利用可能時間、弱点は、出題順と新規問題量にのみ使う。FSRSのstability/difficultyを隠れて補正しない。既存のD-006および[FSRS_SPEC.md](FSRS_SPEC.md)を継続する。

## D-022 — Keep medical specialization profile-based

医学のtaxonomy、試験種別、生成preferenceはcourse study profileとして設定可能にし、医学以外のdomainを排除するDB・API境界を作らない。

## D-023 — Closed beta follows Phase 6 P0, not feature completeness

Phase 6 P0のtrust、daily prescription、計測、onboardingのexit gateを満たした時点でclosed betaを開始する。高度な問題形式や収益化を待ってbetaを遅らせない。

## D-024 — Grounding is deterministic and blocks by default

Grounding Quality v1はAI confidenceや意味類似だけで安全と判断しない。PDF/document/chunk/page/excerptと正規化済み文字列の決定論的規則を保存し、複数のquality flagから優先代表statusを導出する。`approved && grounded`だけを標準学習へ入れ、`weak_evidence`もP6-03のfeedback calibrationが得られるまでは安全側で除外する。品質結果は所有者検証済みRPCだけが変更でき、編集後は必ず再検証する。

## D-025 — Quality feedback is an owner-scoped signal, not an automatic verdict

P6-03では同一ユーザー・同一Learning Object・同一feedback typeを一意にし、再タップはtoggle解除とする。異なるtypeは同時に保持でき、任意コメントは更新可能にする。feedback metadataは所有者検証済みRPCがLearning Objectから導出し、PDF本文、根拠抜粋、問題/回答、学習者回答を複製しない。

`wrong`、`weak_evidence`、`ambiguous`、`duplicate`はGrounding Qualityとの相関分析に利用できるが、1件の報告でgrounding status、問題本文、ユーザー編集、FSRS、学習キューを自動変更しない。private教材では将来、本人に次回学習から除外する確認付きoptionを提示できる。共有教材を導入する場合は複数報告と管理者確認を必須にし、wrong/source mismatchは再検証を促す候補とする。自動隔離thresholdはβデータ取得後まで決めない。P6-06 Product Eventと統合するまで、feedback table自体を大規模event基盤へ置き換えない。

## D-026 — Daily prescription selects work; ratings alone schedule FSRS

P6-04はprofile、exam日、importance、chapter coverage、過去のAgain/lapse/回答時間、既存dueを使って、今日の順番・新規導入量・過負荷表示を決める。`difficulty`、`stability`、`retrievability`、`due_at`を処方が直接変えることはない。処方itemの完了は既存`record_study_review`がsession itemを完了した後だけ同期する。

処方は入力fingerprintを保存して同じ日・同じprofile/object/review状態のsnapshotを再利用する。profile versionまたは入力値が変われば新規snapshotを作る。7日forecastの新規分は確定日程ではなく、既存dueと安全な見積りによる近似として表示する。P6-05は表示を拡張してもこの所有権・FSRS境界を変更しない。

## D-027 — Dashboard is an actionable read model, not a second scheduler

P6-05はP6-04の処方、P6-02のgrounding、P6-03のfeedback、Phase 5のFSRS sessionを一つのowner-scoped read modelとして表示する。順位はactive session、overdue、plan risk、exam date、essential unlearned、titleの決定論的順序とする。dashboardはFSRS値、grounding status、feedback、profileを直接更新せず、既存の認可済み操作へ遷移する。Product Event保存はP6-06、sample course/onboardingはP6-07まで導入しない。

## D-028 — Product Events are privacy-safe observations with reject-by-default properties

P6-06 uses only first-party Supabase Product Events. They are observations for funnels and navigation, never a substitute for review logs/states, prescriptions, sessions, feedback, or grounding. Event names, version, source, route key, entity IDs, and per-event primitive property allowlists are typed. Unknown, nested, PII-like, URL, content, answer, comment, goal, credential, and fingerprint/cookie properties are rejected rather than silently dropped. The browser has no direct table mutation; server/client helper calls use an `auth.uid()` owner-checking RPC and deterministic idempotency. Tracking is best-effort, raw events are retained 180 days, and only service-role maintenance can purge them. P6-07 may reuse the caller-scoped Activation Status API but does not gain onboarding UI from this ticket.

## D-029 — Onboarding is UX state; Activation is domain state

P6-07 stores only path, last displayed step, sample choice and dismiss/resume/version context. It never mirrors the five Activation conditions. Completion is set only after P6-06 derives Activation from Course/profile, document/job, approved-grounded objects and valid review logs. The prepared demo is original educational-only, non-clinical material cloned into ordinary owner-owned records rather than shared rows.

## D-030 — Medical taxonomy is versioned metadata, not the generic model or a mastery score

`medical-v1`を医学courseへ加算し、generic category、PDF provenance、Grounding、FSRSを置き換えない。明確なlegacy mappingだけを決定論的にbackfillし、曖昧な対応はsuggested、未知は未分類とする。confirmed user decisionは再処理で上書きしない。医学taxonomyは新規問題選定の控えめなtie-breakerには使えるが、dueやFSRS内部値、習熟度を変更・推定しない。

## D-031 — Question routing is versioned, deterministic, and overwrite-safe

`question-router-v1`はmanual override、profile preference、confirmed taxonomy、安全な決定論的backfill、legacy category、generic fallbackの順で実装済み形式だけを選ぶ。exam typeは補助理由に限り、PDFにない内容を加えない。未実装の高度形式が適切な場合はAtomic Q&Aへ縮退し理由を残す。

route decisionは生成前に保存する。approved、user-edited、user-confirmed、reviewed問題は自動置換せず、明示再生成も別candidateにする。Product Eventは判断の正ではなく、失敗してもdomain処理を失敗させない。

## D-032 — Cause/Effect requires explicit causal evidence, not taxonomy or association alone

`question-router-v2`は医学taxonomyを候補選択に使えるが、Cause/Effect生成にはsource excerpt内の単一かつ明示的な因果表現と方向を別途要求する。関連・相関、根拠欠落、方向曖昧、複数因果ではAtomic Q&Aへ縮退し、理由をroute snapshotへ残す。generic courseは自動Cause/Effectにせず、同じ根拠条件を満たすmanual overrideだけを許す。

Cause/Effectは既存Learning Object/approval/Grounding/Study/FSRS境界を再利用する。causeとeffectは正規化完全包含で確認し、80% bigramのような近似は「前負荷」と「後負荷」の誤同一視を避けるため因果項へ使わない。弱い因果根拠を自動承認せず、user-edited/confirmed/reviewed内容を再処理で上書きしない。

## D-033 — Compare/Contrast requires paired source evidence and shared axes

`question-router-v3`はtaxonomyを候補信号にだけ使い、source内の明示された2対象、両方に適用できる2〜4軸、少なくとも1つの支持された差異がなければCompare/Contrastを選ばない。generic courseは自動選択せず、manual overrideも同じ根拠条件を要求する。不足時はAtomic Q&Aへfallbackし理由をsnapshotへ残す。

比較は`compare-contrast-v1`の構造化pointとして保存し、自由文表や外部知識で穴埋めしない。既存Learning Object/approval/Grounding/Study/FSRS境界を再利用し、編集はrevisionと再確認を必須にする。protected objectは上書きせず、Product Eventは本文を持たない観測に限定する。
