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
