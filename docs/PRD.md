# Product requirements

## Vision

Memory Forgeは、PDF内の知識をその性質に合う想起課題へ再設計し、ユーザーごとの記憶状態に応じて定着まで管理するサービスである。要約やカードの大量生成ではなく、**根拠のある最小知識単位・能動的想起・個人最適化された復習**を中心価値とする。

## Target users and modes

大量のPDF教材を扱う医学生、大学生、資格受験者、語学・法律・歴史・理系学習者、社会人を対象とする。データモデルは医学専用にせず、`general | medicine | language | law | history | science | custom` を持つ。

Go-to-marketのbeachheadは、日本の医学部3〜6年生である。これは初期の検証対象を狭める意思決定であり、上記の対象domainやprofile-based architectureを医学専用に変更するものではない。詳細は[BEACHHEAD_MARKET.md](BEACHHEAD_MARKET.md)および[POSITIONING.md](POSITIONING.md)を参照する。

## Primary journey

1. 登録またはログインする。
2. 1件以上のPDFと教材名、科目、目的、試験日、学習時間、習熟度、重点、希望問題数、優先度、除外ページを登録する。
3. テキスト抽出、章検出、意味チャンク、Knowledge Item、重複・矛盾、問題、根拠、品質の各段階を確認する。
4. 問題を確認・編集・公開する。ユーザー編集は明示的再生成まで保護する。
5. 答えを見ずに回答し、即時フィードバック後にAgain / Hard / Good / Easyを自分で選ぶ。
6. FSRSのdueに従って今日の復習を行い、履歴と分析を確認する。

## Learning requirements

- Active Recall: 回答前に正解を表示しない。
- Minimum Information: 原則1問1論点。比較・因果・手順等は統合を許す。
- Immediate Feedback: 正解、回答、判定、解説、誤り、混同、根拠、ページを返す。
- Interleaving: 関連テーマを適度に混ぜる。
- Source Grounding: 文書、ページ、抜粋、チャンク、AI確信度を失わない。
- Spaced Repetition: 固定間隔や独自SM-2ではなくFSRSを使用する。

## MVP scope

MVPにはSupabase Auth、複数PDF、埋め込みテキスト抽出、ページ保持、Knowledge Item、Atomic Q&A、Cloze、Zod検証、根拠表示、ユーザー編集、FSRS復習、履歴、基本分析、モバイル、RLS、テストを含む。OCR自動化、SNS、ランキング、マーケット、音声、手書き、Image Occlusion、高度な図表、共同編集、ネイティブアプリ、複雑なベクトル検索は含めない。

## Current delivery

Phase 0〜5を実装済み。private Storage、ページ単位抽出、根拠照合済みKnowledge Item、Atomic Q&A/Cloze、編集保護、FSRS review state/log/session、今日の復習、基本dashboardまで接続した。実Supabaseでのcross-tenant RLS/RPC確認、advanced analytics、Phase 6のtrust・daily prescription機能は未実装であり、MVP完成とは呼ばない。
