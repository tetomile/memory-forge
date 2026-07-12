# Decisions

## D-001 — Supabase is the system of record

要件がPostgreSQL/Auth/Storage/RLSを明示するため、SitesのD1/R2ではなくSupabaseを使う。`.openai/hosting.json`のD1/R2はnull。browser storageをユーザーデータの正としない。

## D-002 — Current Next-compatible Sites runtime

空workspaceの初期化規約に従い、Next.js 16互換のVinext starterを採用した。App Routerのroute/layout/component構造を維持し、Cloudflare Worker互換ESMを出力する。Node 22.13以上を必須とする。

## D-003 — Publishable key terminology

Supabaseの現行key modelに合わせ`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`を使う。legacy anon keyでも同じ公開境界だが、新規setupはpublishable keyを優先する。service roleはserver only。

## D-004 — Auth security

email/passwordをMVPの第一経路とし、`@supabase/ssr`を使う。proxyでtokenをrefreshし、RLSを認可の最終境界にする。未検証の`getSession()` userを認可に使わない。

## D-005 — Full relational MVP schema now

Phase 1で後続Phaseの主要tableと制約をmigrationへ含め、RLSの所有権連鎖を先に固定する。embeddingはMVPに不要なため追加しない。

## D-006 — FSRS library deferred until Phase 5

更新の速いlibrary APIを早期に凍結しない。永続化列とadapter境界だけを設計し、Phase 5開始時にTypeScript型、license、maintenance、公式usageを再確認して導入する。

## D-007 — PDF validation is defense in depth

Phase 1 UIで早期フィードバックを行うが、Phase 2のserver validationを必須とする。client validationだけで安全とみなさない。

## D-008 — Preserve physical pages before semantic chunks

Phase 2では1物理ページを1`document_chunks` rowとして保存し、`page_start = page_end`を保証する。空ページも削除しない。semantic chunkingはPhase 3で、元のpage provenanceを維持した別処理として追加する。

## D-009 — Use unpdf behind a server adapter

Cloudflare/Next server runtimeでページ配列を取得できる`unpdf`を採用し、アプリは`PdfTextExtractor` interfaceだけへ依存する。PDF本文は非信頼データであり、命令として解釈しない。

## D-010 — OCR is classification-only in Phase 2

全体文字数、textを持つページ比率、平均文字数からOCR必要を判定する。OCR実行や不完全なtextの公開は行わず、document/jobを`needs_review`にする。

## D-011 — Strict output plus independent grounding

Responses APIのstrict JSON Schema出力を使うが、それ自体を信頼境界にしない。Providerは`unknown`を返し、Zod、chunk ID、実page、実excerptをアプリ側で照合してから保存する。

## D-012 — One persisted batch per request

document_chunksを最大約12,000文字へ分割し、HTTP request 1回につき1batchだけ処理する。batch statusとinput hashを永続化し、失敗範囲だけ再試行する。

## D-013 — No embeddings in Phase 3

ベクトルDBやembedding列は追加しない。正規化タイトル、文字ngram、description、source excerpt、数値、肯定否定信号を交換可能なdetectorへ閉じ込める。将来のsemantic detectorへ置換可能にする。

## D-014 — Candidate, not verdict

複数PDF間の重複・矛盾はcandidate linkとして保存する。自動的に正しい項目を決めず、未確認項目を`needs_review`にする。ユーザー確認・編集済み項目はAI更新対象外にする。
