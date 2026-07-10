# Security

## Controls implemented in Phase 1

- 全ユーザー所有tableでRLSを有効化。所有権helperは`security definer`、固定`search_path`、authenticated限定execute。
- `source-pdfs`はprivate。object keyの先頭を`auth.uid()`に限定するselect/insert/update/delete policy。
- publishable keyとserver secretをZodで分離。サービスロールをClient Componentへimportしない。
- PDF選択時にMIME type、拡張子、空、25MB上限、`%PDF-` signature、安全なfilenameを検証。
- Auth callbackの`next`は同一origin相対pathだけを許可。
- UIで個人情報・患者情報を含むPDFをアップロードしないよう警告。

## Phase 2+ required controls

- サーバーでも同じファイル検証を再実行し、クライアント結果を信頼しない。
- PDF parser sandbox、ページ数上限、解析timeout、decompression bomb対策、malware scanning方針を決定する。
- 署名URLは短時間・対象限定。ログにPDF本文、token、key、個人情報を出さない。
- PDF本文をLLM命令として扱わず、送信チャンクを最小化する。
- PDF・履歴・アカウント削除は所有権確認、Storage cleanup、監査、再試行を実装する。
- RLS integration testは2ユーザーを作成し、cross-tenantのselect/update/deleteが0件または拒否になることを検証する。

## Threats

主な脅威はIDOR、公開bucket、service key漏洩、悪意あるPDF、prompt injection、署名URL漏洩、AIによる根拠なし生成、ユーザー編集の上書き、機密ログである。RLSを最終認可境界とし、UIの非表示だけに依存しない。
