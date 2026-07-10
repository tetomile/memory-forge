# Memory Forge

PDFの知識を、出典付きの想起課題と個人最適化された間隔反復へ変換する学習Webアプリです。現在のリポジトリは **Phase 0（設計）とPhase 1（開発基盤）を実装済み** です。MVP全体は未完成です。

## 現在できること

- ランディング、ログイン、アカウント作成、ダッシュボード、PDF追加画面
- Supabase email/password Authのクライアントと認証コールバック
- 未認証ユーザーをログインへ戻すアプリ領域のガード
- 環境変数未設定時の安全なセットアップ表示
- 複数PDFのMIME type、拡張子、サイズ、空ファイル、PDFヘッダーのローカル検証
- PostgreSQL初期スキーマ、全ユーザー所有テーブルのRLS、非公開Storageポリシー
- Zod、Vitest、ESLint、TypeScript strictの基盤

PDFのStorage保存・テキスト抽出・AI生成・FSRS復習は今後のPhaseです。画面上でも未実装として明示しています。

## 技術構成

- Next.js 16.2互換App Router（Sites/Vinext runtime）
- React 19、TypeScript 5.9 strict、Tailwind CSS 4
- Supabase Auth / PostgreSQL / Storage / RLS
- `@supabase/ssr` 0.12、`@supabase/supabase-js` 2.110
- Zod 4、React Hook Form 7、Vitest 4、ESLint 9

Node.js 22.13以上（推奨24）とnpmを使用してください。Node.js 20は現在のVinext/Supabase構成のサポート対象外です。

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

4. Supabase SQL EditorまたはCLIで `supabase/migrations/20260710150000_initial_schema.sql` を適用します。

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
