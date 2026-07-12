# Implementation plan

## Phase 0 — design

Repository audit、技術選定、本文書群、data/security/AI/FSRS設計。完了。

## Phase 1 — foundation

UI/auth/env/migration/RLS/storage/test/build。実装済み。実Supabase integration validationのみ環境設定後に実施。

## Phase 2 — PDF processing

実装済み。認証済み実環境での2ユーザーStorage/RLS検証のみ、Supabase認証情報の設定後に実施する。

1. courseを作成し、PDFごとに`{uid}/{course}/{document}/...`へupload。
2. security-invoker RPCでdocument/jobを同一transaction登録し、サーバー側でファイルと権限を再検証。
3. `unpdf` adapterで物理ページごとのtextとpage countを抽出。空ページもpage chunkとして保持。
4. text densityからOCR必要を判定し、`needs_review`として表示。Phase 2ではOCR自体を実行しない。
5. persisted job progress、error、failed stepからのretry、Storageを含む削除をUIへ接続。
6. unit/integration testでは実PDFを生成し、uploadからextract/persist/retry/OCR判定を検証。

## Phase 3 — grounded Knowledge Items

実装済み。実OpenAI/Supabase環境での生成品質評価と2ユーザーRLS integrationのみ環境設定後に実施する。

1. document_chunksをページ・chunk provenance付きの最大約12,000文字batchへ分割。
2. 交換可能な`LearningContentProvider`からstrict Structured Outputsを取得し、Zodと実本文で検証。
3. 章・見出し・テーマ・概念、parent、前提・関連join、confidence・importance・difficulty・categoryを段階保存。
4. batch checkpointにより完了範囲を再利用し、失敗batchだけ再試行。ユーザー確認・編集済みbatchは置換しない。
5. embeddingなしの正規化・文字ngram・根拠類似と数値／極性信号で重複・矛盾候補を作成。
6. 一覧、章・テーマfilter、PDF名・ページ・抜粋、確認・非公開・論理削除、進捗をUI/APIへ接続。

## Phase 4–7 (next: Phase 4)

- Phase 4: Atomic Q&A/Cloze、provider、品質検証、編集/削除/再生成、userEdited保護。
- Phase 5: answer、判定修正、FSRS、review logs/states、今日の復習。
- Phase 6: 時間、正答、初回、Again、章別、7日forecast。
- Phase 7: RLS integration、unit/integration/E2E、mobile/accessibility、failure recovery、production runbook。
