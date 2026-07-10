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
