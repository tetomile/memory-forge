# Acceptance criteria

## Phase 0 — complete

- [x] 空のGit repository、runtime、既存機能、初期検証状態を調査した。
- [x] PRD、architecture、data model、AI、FSRS、security、受入条件、計画、decisionを保存した。
- [x] MVP全体と今回のPhase 0/1を分離した。

## Phase 1 — complete when checks pass

- [x] Next.js互換App Router、React、strict TypeScript、Tailwind UI基盤。
- [x] Supabase browser/server/session client、email/password登録・ログイン・callback。
- [x] 初期Postgres migration、RLS、private Storage bucket/policies。
- [x] 型安全な環境変数と`.env.example`。未設定でもセットアップ表示ができる。
- [x] landing、auth、dashboard、PDF upload skeleton、mobile navigation、loading/empty/setup状態。
- [x] Zod、PDF file validation、Vitestの基本unit test。
- [ ] 実Supabase projectでsignup/login/RLSをintegration検証（credentials未提供のため環境依存）。
- [x] `typecheck`, `lint`, `test`, `build`がすべて成功（最終依存更新後に再実測する）。

## MVP — not complete

MVPはPDFの保存・ページ抽出・根拠付き問題生成・ユーザー編集保護・FSRS更新・今日の復習・履歴・分析・cross-user RLS test・主要E2Eの全項目が成功した時だけ完成とする。Phase 0/1の完了をMVP完成と呼ばない。

## Phase 2 — PDF processing

- [x] 複数PDFをクライアントとサーバーで検証する。
- [x] private Storageへユーザー/course/document別pathで保存する。
- [x] documentsとextract_text processing jobを1 DB transactionで登録する。
- [x] テキスト埋め込みPDFをページ配列として抽出する。
- [x] 空ページを含め、実ページ番号をdocument_chunksへ保存する。
- [x] OCR必要PDFを検出し、通常chunkを公開せず`needs_review`にする。
- [x] progress、error、retry、Storage/関連データ削除をUI/APIへ接続する。
- [x] 実PDFとインメモリSupabase代替でupload→抽出完了をintegration testする。
- [ ] 実Supabase projectで2ユーザーのStorage/RLS integration testを行う（資格情報未提供）。

## Phase 3 — grounded Knowledge Items

- [x] document_chunksを物理ページ・chunk IDを保持した小batchへ分割する。
- [x] LLM Structured OutputsをZodで検証し、自由文章を直接保存しない。
- [x] source document、実page range、実excerpt、source chunk IDsを保存前に照合する。
- [x] 章・見出し・テーマ・概念とparentId、前提・関連joinを保存できる。
- [x] confidence、importance、estimated difficulty、categoryを保存する。
- [x] 低confidence、重複候補、矛盾候補を自動確定せず`needs_review`にする。
- [x] batch段階保存、失敗範囲retry、ユーザー確認・編集保護を実装する。
- [x] 一覧、章・テーマfilter、根拠表示、確認、非公開、論理削除を接続する。
- [x] fake ProviderとインメモリRepositoryで失敗batchだけのretryをintegration testする。
- [ ] 実OpenAI APIで生成品質・refusal・rate limitを検証する（API key未提供）。
- [ ] 実Supabase projectで2ユーザーのKnowledge Item RLS integration testを行う（資格情報未提供）。

## Phase 4 — grounded Learning Objects

- [x] 根拠付きAtomic Q&A/Clozeを交換可能Providerから構造化生成する。
- [x] Zod、実PDF provenance、品質規則で検証し、低品質候補を`needs_review`にする。
- [x] 一覧、編集履歴、承認、非公開、論理削除、再生成候補を接続する。
- [x] ユーザー編集・確認済みLearning ObjectをAI再処理で上書きしない。

## Phase 5 — FSRS review

- [x] `ts-fsrs`のAgain/Hard/Good/Easyと完全なCard stateを永続化する。
- [x] 自動回答判定とユーザー修正をratingから分離し、追記型review logへ保存する。
- [x] review state/log、study session/item、集計を冪等な1 RPC transactionで更新する。
- [x] 今日、新規、復習、教材別、5分、10分のqueueと中断・再開・結果をUI/APIへ接続する。
- [x] dashboardに今日のdue、期限超過、推定時間、7日forecastを実データで表示する。
- [x] Unit Test、インメモリIntegration Test、Migration/RLS security testが成功する。
- [x] `typecheck`, `lint`, `test`, `build`がNode 24.14.0ですべて成功する。
- [ ] 実Supabase projectで2ユーザーのreview RLS/RPC integration testを行う（資格情報未提供）。

## Phase 6 — planned, not implemented

Phase 6のP0/P1/P2は[ROADMAP_V2.md](ROADMAP_V2.md)および[PHASE6_SPEC.md](PHASE6_SPEC.md)を正とする。course study profile、grounding-quality v1、quality feedback、daily prescription、product events、beta onboardingはいずれも未実装であり、Phase 5の実Supabase migration/RLS検証を完了してから受入基準を追加する。
