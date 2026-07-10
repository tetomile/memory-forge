# Implementation plan

## Phase 0 — design

Repository audit、技術選定、本文書群、data/security/AI/FSRS設計。完了。

## Phase 1 — foundation

UI/auth/env/migration/RLS/storage/test/build。実装済み。実Supabase integration validationのみ環境設定後に実施。

## Phase 2 — PDF processing (next)

1. course/documentを同一transactionで作成し、`{uid}/{course}/{document}/...`へupload。
2. jobを作り、サーバー側でファイル・権限を再検証。
3. parser adapterでページごとのtext、page count、heading candidateを抽出。
4. text密度からOCR必要を判定し、無理に通常処理しない。
5. semantic chunkを保存し、progress/error/retryを画面へ配信。
6. unit/integration/E2EとStorage/RLSを2ユーザーで検証。

## Phase 3–7

- Phase 3: Knowledge Item、Zod、根拠、重複・矛盾、needs_review。
- Phase 4: Atomic Q&A/Cloze、provider、品質検証、編集/削除/再生成、userEdited保護。
- Phase 5: answer、判定修正、FSRS、review logs/states、今日の復習。
- Phase 6: 時間、正答、初回、Again、章別、7日forecast。
- Phase 7: RLS integration、unit/integration/E2E、mobile/accessibility、failure recovery、production runbook。
