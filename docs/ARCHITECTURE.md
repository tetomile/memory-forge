# Architecture

## Runtime boundaries

```text
Browser UI
  ├─ Supabase publishable client → Auth / RLS-protected APIs
  └─ Next route/server boundary
       ├─ PDF module → private Storage → extraction jobs
       ├─ AI module → replaceable LearningContentProvider
       └─ FSRS module → review_states + append-only review_logs
```

UIは`app/`と`components/`、ビジネスルールは`features/`、外部境界は`lib/`へ分離する。ブラウザにはpublishable keyのみを渡す。サービスロール、LLMキー、署名URL発行、重いPDF/AI処理はサーバー境界に置く。

## Modules

- `features/pdf`: ファイル検証、抽出、ページ正規化、チャンク。OCR判定は抽出器の結果型で表現する。
- `features/knowledge`: Knowledge Item、重複、矛盾、マップ。
- `features/ai`: provider interface、Zod schema、プロンプト、検証、ジョブ再試行。
- `features/review`: FSRS adapter、rating mapping、due更新、queue ranking。
- `lib/supabase`: browser/server/proxy client。データ所有権はRLSが最終境界。

## Async pipeline

`processing_jobs`を段階別のチェックポイントとして使う。各段階はidempotentにし、`pending → processing → completed | failed | needs_review | cancelled`を保存する。失敗時は最後に成功した成果を再利用し、対象段階から再開する。長時間処理をHTTPリクエストへ閉じ込めない。

## Deployment note

サイト表面はNext.js互換App RouterをSites/Vinextで実行する。永続データは要件どおりSupabaseを使用し、Sites D1/R2は無効のままにする。実運用前にジョブ実行基盤とSupabaseリージョンを決定する。
