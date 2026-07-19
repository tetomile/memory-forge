# Memory Forge

PDFの知識を、出典付きの想起課題と個人最適化された間隔反復へ変換する学習Webアプリです。Phase 0〜Phase 6 P1の学習基盤に加え、OpenAI Build WeekのEducation Track向け拡張 **Memory Forge: Rounds** を実装しています。

## Memory Forge: Rounds

**“Every mistake becomes future practice.”**

`/rounds`では登録やPDFアップロードなしに、合成された急性胸痛症例を約3分で完走できます。自由回答を意味評価し、`recognized / missed / unsafe / unsupported`、根拠、回答に応じた次の質問を表示します。症例後は見落としから復習候補を作り、利用者がApproveした候補だけを既存FSRS adapterで将来の復習予定へ変換します。

- **Live Mode:** GPT-5.6 Sol Responses APIのstrict Structured Outputsを使用します。
- **Fallback Mode:** 検証済みの決定論的fixtureだけを使い、外部APIを呼びません。Liveとして表示しません。
- 症例、患者状態、分岐、risk、根拠ID、FSRS登録条件は決定論的コードが管理します。
- 合成症例のみを扱います。Educational use onlyで、患者固有の医学的助言ではありません。

最短のローカルデモは次のとおりです。

```bash
nvm use
npm ci
npm run dev
```

ブラウザで `http://localhost:3000/rounds` を開き、Fallback Modeのまま `Start a Round` を選びます。Live Modeはサーバー専用`OPENAI_API_KEY`に加えて`ROUNDS_LIVE_ENABLED=true`を明示した場合だけ有効です。

Build Weekで追加した範囲、3分デモ台本、AIと決定論的コードの境界は[BUILD_WEEK_SUBMISSION.md](docs/BUILD_WEEK_SUBMISSION.md)、検証結果は[ROUNDS_VERIFICATION.md](docs/ROUNDS_VERIFICATION.md)を参照してください。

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
- 根拠付きAtomic Q&A/Cloze生成、品質検証、編集履歴、承認・非公開・削除、再生成候補
- `ts-fsrs`によるAgain/Hard/Good/Easy、review state、追記型review log、再送の冪等性
- 今日・新規・復習・教材別・5分・10分の学習セッション、中断再開、結果、7日due予測
- 未認証で完走できるRounds合成症例、意味評価、決定論的分岐、根拠、AAR、承認済み候補のFSRS予定化
- PostgreSQL初期スキーマ、全ユーザー所有テーブルのRLS、非公開Storageポリシー
- Zod、Vitest、ESLint、TypeScript strictの基盤

OCRそのものは実装せず、必要なPDFを`needs_review`として停止します。Phase 6 P0/P1の教材別学習プロファイル、Grounding Quality、品質フィードバック、Daily Prescription、Dashboard、privacy-safe Product Events、Onboarding、医学taxonomy、問題形式router、生成versioningと医学benchmarkは実装済みです。β用外部Supabase、実OpenAIモデル、公開環境の最終検証は未完了です。Phase 5のlocal Supabase cross-user RLS/E2E検証は[PHASE5_VERIFICATION.md](docs/PHASE5_VERIFICATION.md)に記録しています。

## 技術構成

- Next.js 16.2互換App Router（Sites/Vinext runtime）
- React 19、TypeScript 5.9 strict、Tailwind CSS 4
- Supabase Auth / PostgreSQL / Storage / RLS
- `@supabase/ssr` 0.12、`@supabase/supabase-js` 2.110
- unpdf 1.6（serverless PDF.js build）
- OpenAI Responses API Structured Outputs（交換可能なProvider adapter）
- ts-fsrs 5.4.1（FSRS v6、fuzz無効の決定論的adapter）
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

3. Supabase Dashboardの Project Settings > API からURLとpublishable keyを設定します。Phase 3/4生成を実行する場合はサーバー専用`OPENAI_API_KEY`を設定します。`SUPABASE_SERVICE_ROLE_KEY`はPhase 1〜5の通常実行には不要です。どちらのsecretもクライアントへ公開しないでください。

4. ローカルSupabaseでは、既存データを破棄してよい開発環境に限り、全Migrationをゼロから適用します。

   ```bash
   npx supabase start
   npx supabase db reset
   ```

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

## Phase 5 FSRS復習

1. 承認済みLearning ObjectだけをRLS下で取得し、FSRS due、新規、重要度、期限超過、lapse、回答時間から出題順を決めます。
2. 回答は表記正規化と許容解答への完全一致で自動判定します。AI判定はratingを決めず、ユーザーがAgain/Hard/Good/Easyを選択します。
3. `ts-fsrs`のCardを単一adapterでDB形式へ変換し、review state更新、追記型review log、session集計を1 RPC transactionで保存します。
4. review state/log/sessionの直接書込みpolicyは削除し、所有権を再検証するauthenticated RPCだけに限定します。idempotency keyの再送は保存済み結果を返します。
5. `/review`で回答前後、ヒント、判定修正、根拠PDF、中断再開、進捗、結果を表示し、dashboardで今日の件数と7日due予測を表示します。

実Supabase資格情報がない環境では、実DBへのmigration適用と2ユーザーRLS実測は行えません。Unit Test、インメモリIntegration Test、migration security testでFSRS・transaction構造・cross-user拒否を検証できます。

## 検証

```bash
npm run typecheck
npm run lint
npm run test
npm run test:e2e:rounds
npm run test:e2e:local
npm run benchmark:medical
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
- [Build Week submission](docs/BUILD_WEEK_SUBMISSION.md)
- [Rounds scope](docs/ROUNDS_SCOPE.md)
- [Rounds verification](docs/ROUNDS_VERIFICATION.md)
