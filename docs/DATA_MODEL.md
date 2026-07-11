# Data model

## Ownership graph

```text
auth.users 1─1 profiles
auth.users 1─N courses 1─N documents 1─N document_chunks
                  └─N knowledge_items ─N learning_objects
auth.users 1─N review_states / review_logs / study_sessions
documents 1─N processing_jobs
```

Knowledge Itemの前提・関連はjoin table、チャンク根拠は`knowledge_item_sources`で正規化する。Learning Objectは単一の主文書・ページ・抜粋に加え、`source_chunk_ids`で複数根拠を保持する。

## Integrity decisions

- UUID primary key、UTC `timestamptz`、列挙値はPostgres enum。
- `courses.user_id`を所有権の根とし、子はcascade delete。レビュー履歴はlearning object削除時cascadeする。
- Storage objectとDB行はDB外部キーで結べないため、削除サービスがStorageを先に削除し、失敗を再試行可能に記録する。
- `documents.text_character_count`と`text_page_count`でOCR判定結果を追跡する。
- Phase 2のpage chunkは必ず`page_start = page_end = PDF実ページ番号`とし、空ページも空文字chunkとして保存する。ページ番号を圧縮しない。
- document削除はKnowledge Item、Learning Object、chunk、jobへcascadeする。Storageは先に削除する。
- `review_states`は`(user_id, learning_object_id)`で一意。FSRSが必要とするstate、difficulty、stability、retrievability、due、last review、scheduled/elapsed days、reps、lapsesを欠損させない。
- review logは監査可能な追記型。修正判定は別列に保存し、過去値を書き換えない。
- 頻出の所有権join、due、status、document/course、job statusへindexを置く。

完全なDDLは`supabase/migrations/`内の順序付きSQLを正とする。
