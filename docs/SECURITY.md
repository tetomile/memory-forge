# Security

## Controls implemented in Phase 1

- 全ユーザー所有tableでRLSを有効化。所有権helperは`security definer`、固定`search_path`、authenticated限定execute。
- `source-pdfs`はprivate。object keyの先頭を`auth.uid()`に限定するselect/insert/update/delete policy。
- publishable keyとserver secretをZodで分離。サービスロールをClient Componentへimportしない。
- PDF選択時にMIME type、拡張子、空、25MB上限、`%PDF-` signature、安全なfilenameを検証。
- Auth callbackの`next`は同一origin相対pathだけを許可。
- UIで個人情報・患者情報を含むPDFをアップロードしないよう警告。

## Controls implemented in Phase 2

- サーバーでも同じファイル検証を再実行し、クライアント結果を信頼しない。
- parserはサーバー専用adapterへ隔離し、1000ページ上限、25MB上限、Storage download timeout、PDF.jsのeval無効化を適用する。
- PDF本文、抽出text、token、key、個人情報をログへ出さない。PDFの署名URLを発行せず、認証済みサーバーがprivate objectを取得する。
- PDF本文をLLM命令として扱わず、送信チャンクを最小化する。
- PDF削除はRLSで所有権を確認し、Storage objectを先に削除してから関連DB行をcascade削除する。
- Storage keyを4要素に固定し、user/course/documentの所有関係をpolicy helperで検証する。document登録RPCも同じpath prefixを検証する。

## Remaining Phase 2 security validation

- malware scanningはMVP外。運用導入前に非同期scanner/quarantine方式を決定する。
- 圧縮爆弾専用scannerは未実装。入力サイズ・ページ数・download timeout・parser error stopで上限を設ける。
- RLS integration testは2ユーザーを作成し、cross-tenantのselect/update/deleteが0件または拒否になることを検証する。

## Threats

主な脅威はIDOR、公開bucket、service key漏洩、悪意あるPDF、prompt injection、署名URL漏洩、AIによる根拠なし生成、ユーザー編集の上書き、機密ログである。RLSを最終認可境界とし、UIの非表示だけに依存しない。
