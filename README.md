# Memory Forge

PDFの知識を、出典付きの想起課題と個人最適化された間隔反復へ変換する学習Webアプリです。現在のリポジトリは **Phase 0（設計）、Phase 1（開発基盤）、Phase 2（PDF処理）を実装済み** です。MVP全体は未完成です。

## 現在できること

- ランディング、ログイン、アカウント作成、ダッシュボード、PDF追加画面
- Supabase email/password Authのクライアントと認証コールバック
- 未認証ユーザーをログインへ戻すアプリ領域のガード
- 環境変数未設定時の安全なセットアップ表示
- 複数PDFのMIME type、拡張子、サイズ、空ファイル、PDFヘッダーのクライアント・サーバー二重検証
- ユーザー別private Storageへの保存、documents/processing_jobsの登録
- テキスト埋め込みPDFのページ単位抽出と、空ページを含むページ番号付きdocument_chunks
- OCR必要判定、処理進捗、失敗工程からの再試行、Storageを含むPDF削除
- PostgreSQL初期スキーマ、全ユーザー所有テーブルのRLS、非公開Storageポリシー
- Zod、Vitest、ESLint、TypeScript strictの基盤

AIによるKnowledge Item・問題生成とFSRS復習は今後のPhaseです。OCRそのものは実装せず、必要なPDFを`needs_review`として停止します。

## 技術構成

- Next.js 16.2互換App Router（Sites/Vinext runtime）
- React 19、TypeScript 5.9 strict、Tailwind CSS 4
- Supabase Auth / PostgreSQL / Storage / RLS
- `@supabase/ssr` 0.12、`@supabase/supabase-js` 2.110
- unpdf 1.6（serverless PDF.js build）
- Zod 4、React Hook Form 7、Vitest 4、ESLint 9

Node.js 22.13以上が必須で、開発・検証の固定版は`.nvmrc`の **24.14.0** です。`nvm use`で合わせてください。Node.js 20は現在のVinext/Supabase構成のサポート対象外です。

## ローカルセットアップ

1. 依存関係をインストールします。

   ```bash
   npm ci
   ```

2. 環境変数を作成します。

   ```bash
   cp .env.example .env.local
   ```

3. Supabase Dashboardの Project Settings > API からURLとpublishable keyを設定します。`SUPABASE_SERVICE_ROLE_KEY`はPhase 1の通常実行には不要です。クライアントへ公開しないでください。

4. Supabase CLIで`supabase/migrations/`を順番に適用するか、SQL Editorで次の順に適用します。

   - `20260710150000_initial_schema.sql`
   - `20260711120000_phase2_pdf_pipeline.sql`

5. 開発サーバーを起動します。

   ```bash
   npm run dev
   ```

## Supabase Auth設定

- Email providerを有効にします。
- Site URLをローカルでは `http://localhost:3000` にします。
- Redirect URLへ `http://localhost:3000/auth/callback` を追加します。
- 本番URLでも同じ `/auth/callback` を追加してください。
- 認可判定ではクライアントの `getSession()` を信頼せず、RLSと検証済みclaims/userを使用します。

## Storage規約

`source-pdfs` はprivate bucketです。オブジェクト名は必ず次の形式にします。

```text
{auth.uid()}/{courseId}/{documentId}/{safeFilename}.pdf
```

ユーザー自身の先頭フォルダだけを操作できるStorage RLSをマイグレーションで実装しています。閲覧時はサーバー側で短時間の署名付きURLを発行します。

## Phase 2 PDF処理

1. ブラウザでPDFを早期検証し、`{userId}/{courseId}/{documentId}/{safeFilename}`へ直接uploadします。
2. `register_pdf_document` RPCがdocumentsとextract_text jobを1 transactionで作成します。
3. `/api/pdf/process`が検証済みユーザーのJWTでprivate Storageから再取得し、同じ検証を再実行します。
4. unpdfのserverless PDF.js buildがページ配列を返し、空ページも含めて`page_start = page_end = 実ページ番号`で保存します。
5. テキスト量・テキスト取得ページ率が基準未満ならchunkを公開せず、OCR必要として停止します。
6. jobの工程と進捗を教材画面でpolling表示します。finalize失敗後は保存済みページを再利用して再開します。

実Supabase資格情報がない環境ではUIはセットアップ状態になり、インメモリStorage/Repositoryを使うintegration testでuploadから抽出完了までを検証します。

## 検証

```bash
npm run typecheck
npm run lint
npm run test
npm run test:coverage
npm run build
```

## ドキュメント

- [PRD](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [AI pipeline](docs/AI_PIPELINE.md)
- [FSRS spec](docs/FSRS_SPEC.md)
- [Security](docs/SECURITY.md)
- [Acceptance criteria](docs/ACCEPTANCE_CRITERIA.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Decisions](docs/DECISIONS.md)
