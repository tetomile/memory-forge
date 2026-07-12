# Memory Forge

PDFの知識を、出典付きの想起課題と個人最適化された間隔反復へ変換する学習Webアプリです。現在のリポジトリは **Phase 0（設計）〜Phase 3（根拠付きKnowledge Item）を実装済み** です。MVP全体は未完成です。

## 現在できること

- ランディング、ログイン、アカウント作成、ダッシュボード、PDF追加画面
- Supabase email/password Authのクライアントと認証コールバック
- 未認証ユーザーをログインへ戻すアプリ領域のガード
- 環境変数未設定時の安全なセットアップ表示
- 複数PDFのMIME type、拡張子、サイズ、空ファイル、PDFヘッダーのクライアント・サーバー二重検証
- ユーザー別private Storageへの保存、documents/processing_jobsの登録
- テキスト埋め込みPDFのページ単位抽出と、空ページを含むページ番号付きdocument_chunks
- OCR必要判定、処理進捗、失敗工程からの再試行、Storageを含むPDF削除
- document_chunksを小さなbatchに分けた構造化Knowledge Item生成
- Zodと実chunk本文によるsource document、実ページ、根拠抜粋、chunk IDの照合
- 章・見出し・テーマ・概念の階層、低confidence、重複・矛盾候補のneeds_review化
- Knowledge Item一覧、章・テーマfilter、確認、非公開、論理削除、失敗batch再試行
- PostgreSQL初期スキーマ、全ユーザー所有テーブルのRLS、非公開Storageポリシー
- Zod、Vitest、ESLint、TypeScript strictの基盤

Atomic Q&A/Cloze問題生成とFSRS復習は今後のPhaseです。OCRそのものは実装せず、必要なPDFを`needs_review`として停止します。

## 技術構成

- Next.js 16.2互換App Router（Sites/Vinext runtime）
- React 19、TypeScript 5.9 strict、Tailwind CSS 4
- Supabase Auth / PostgreSQL / Storage / RLS
- `@supabase/ssr` 0.12、`@supabase/supabase-js` 2.110
- unpdf 1.6（serverless PDF.js build）
- OpenAI Responses API Structured Outputs（交換可能なProvider adapter）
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

3. Supabase Dashboardの Project Settings > API からURLとpublishable keyを設定します。Phase 3生成を実行する場合はサーバー専用`OPENAI_API_KEY`を設定します。`SUPABASE_SERVICE_ROLE_KEY`はPhase 1〜3の通常実行には不要です。どちらのsecretもクライアントへ公開しないでください。

4. Supabase CLIで`supabase/migrations/`を順番に適用するか、SQL Editorで次の順に適用します。

   - `20260710150000_initial_schema.sql`
   - `20260711120000_phase2_pdf_pipeline.sql`
   - `20260711160000_phase3_knowledge_pipeline.sql`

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

ユーザー自身の先頭フォルダだけを操作できるStorage RLSをマイグレーションで実装しています。PDF処理時は認証済みサーバーがprivate objectを直接取得します。

## Phase 2 PDF処理

1. ブラウザでPDFを早期検証し、`{userId}/{courseId}/{documentId}/{safeFilename}`へ直接uploadします。
2. `register_pdf_document` RPCがdocumentsとextract_text jobを1 transactionで作成します。
3. `/api/pdf/process`が検証済みユーザーのJWTでprivate Storageから再取得し、同じ検証を再実行します。
4. unpdfのserverless PDF.js buildがページ配列を返し、空ページも含めて`page_start = page_end = 実ページ番号`で保存します。
5. テキスト量・テキスト取得ページ率が基準未満ならchunkを公開せず、OCR必要として停止します。
6. jobの工程と進捗を教材画面でpolling表示します。finalize失敗後は保存済みページを再利用して再開します。

実Supabase資格情報がない環境ではUIはセットアップ状態になり、インメモリStorage/Repositoryを使うintegration testでuploadから抽出完了までを検証します。

## Phase 3 Knowledge Item処理

1. `/knowledge`で抽出完了PDFごとに生成を開始します。
2. 物理ページchunkを最大約12,000文字のbatchへ分割し、API 1回につき1batchだけ処理します。
3. `LearningContentProvider`のOpenAI adapterがResponses APIのstrict JSON Schema出力を取得します。PDF本文は非信頼のuser dataとして渡します。
4. Zod検証後、sourceChunkIdsがbatch内にあること、ページ範囲が実chunkと一致すること、sourceExcerptが実本文中に存在することを再検証します。
5. batch単位でKnowledge Itemと根拠joinを保存します。失敗時は完了batchを再実行しません。
6. 正規化タイトル、根拠文章、文字ngram類似と数値・肯定否定信号から重複／矛盾候補を作り、自動的に正誤を決めず`needs_review`にします。embeddingは導入していません。

OpenAI資格情報がない環境では生成APIはセットアップエラーを返します。fake ProviderとインメモリRepositoryを使うintegration testで、段階保存と失敗batchだけの再試行を検証できます。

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
