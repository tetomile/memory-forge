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

## Controls implemented in Phase 3

- `OPENAI_API_KEY`とmodel設定はserver環境だけで読み、Client Componentへimportしない。サービスロールは使用しない。
- PDF本文は固定system promptと分離した非信頼`source_data`として送信し、本文中の命令を実行しないよう明示する。
- Structured Outputsでも信頼せず、Zod、batch chunk subset、実page range、実excerptの四段階で検証する。
- 1 API requestは1batchだけを処理し、全PDFを巨大なpromptへ連結しない。
- 新規batch/candidate tableへRLSを有効化し、course/document/itemの所有権をすべて確認する。
- constraint triggerがKnowledge Itemのparent course、generation batch、source document、source chunks、page rangeをDBでも検証する。
- ユーザー確認・編集済みKnowledge ItemをAI batch retryで置換しない。

## Remaining Phase 3 security validation

- 実Supabaseの異なる2ユーザーでKnowledge Item、batch、candidate linkへのcross-tenant操作拒否を確認する。
- 実OpenAI APIでrate limit、timeout、refusal、データ保持設定を運用環境ごとに確認する。

## Controls implemented in Phase 4–5

- Learning Objectの生成出力をZodと実PDF provenanceで検証し、ユーザー編集済み内容を再生成で上書きしない。
- review対象をRLSで所有する`approved` Learning Objectだけに限定する。
- review state、追記型review log、study sessionの直接書込みpolicyを削除し、固定`search_path`のauthenticated RPCへ限定する。
- review RPCは`auth.uid()`、session/item/object所有権、active状態を検証し、state/log/session/itemを同一transactionで更新する。
- idempotency keyをユーザー単位で一意にし、再送でFSRS stateやsession集計を二重更新しない。
- `SUPABASE_SERVICE_ROLE_KEY`を使用せず、サーバーAPIもユーザーJWTとRLSを認可境界にする。

## Remaining Phase 5 security validation

- 実Supabaseの異なる2ユーザーでreview state/log/session/itemとRPCへのcross-tenant操作拒否を確認する。

## Controls implemented in Phase 6 P6-01

- `course_study_profiles`はcourseとuserの組合せをtriggerでも照合し、course/user IDの更新を禁止する。profileはcourseごとに一意で、course削除時にcascadeする。
- select/insert/update/deleteは`auth.uid()`と`owns_course(course_id)`の両方を必須にする。RLS policyだけに依存せず、`authenticated`へ必要最小限のtable privilegeを明示的に付与する。
- profile read/update APIはcaller-scoped user JWTのみを使用する。サービスロール、client公開のsecret、security-definer mutation RPCは追加しない。
- Zodは試験種別、習熟度、生成preference、5〜720分、目標長、ユーザーtimezoneでの過去試験日を拒否する。goalやPDF本文をログへ出さない。
- fresh local Supabaseで2ユーザーを作り、双方向のcross-user select/update/deleteとowner偽装insertが拒否されることを実測した。

## Controls implemented in Phase 6 P6-02

- Grounding品質はLearning Object所有権を継承するRLSの下で読む。品質列は`authenticated`にcolumn-level insert/updateを付与せず、`auth.uid()`と`owns_learning_object()`を最初に検証する`SECURITY DEFINER` RPCだけが更新する。
- コンテンツ・根拠・status・validation・userEditedの変更はDB triggerで既存のgrounding結果を失効させる。クライアントが`grounded`を直接指定して学習キューを通過することはできない。
- private `source-pdfs`のsigned URLはLearning ObjectをRLSで取得した後にcaller-scoped clientで5分だけ発行する。サービスロールは使わず、他ユーザーのobject ID/pathではLearning Object読取またはStorage policyのどちらかで拒否される。
- fresh local Supabaseで、所有者のrevalidation/signed URL/session作成と、他ユーザーの読取・revalidation RPC・signed URL拒否、direct grounding write拒否を実測した。検証scriptはローカルのanon keyをメモリ内で読むだけで、保存・出力しない。

## Controls implemented in Phase 6 P6-03

- `learning_object_feedback`はowner-only select/insert/update/delete RLS policyを持つ。table privilegeは`authenticated`のselectだけに限定し、browserがuser ID、course、grounding、profileなどの分析metadataを直接偽装してinsert/updateすることを防ぐ。
- toggle、comment update、deleteは`SECURITY DEFINER` RPCのみが実行する。すべて最初に`auth.uid()`を確認し、Learning Object、feedback、任意study session/review logが同一ユーザー・同一objectに属することを確認する。RPCはanon/publicからrevokeし、authenticatedだけへexecuteを付与する。
- local Supabaseの実ユーザー2名で、ownerのcreate/read/update/delete、同type toggle、複数type、他ユーザーのselect/create/update/delete拒否、他人のLearning ObjectへのRPC、user ID偽装のdirect insert拒否を実測した。テスト用パスワード・keyはログやGitへ保存しない。
- feedbackは品質シグナルであり、grounding status、AI生成本文、ユーザー編集、FSRS stateを変更する権限を持たない。PDF本文、根拠抜粋全文、回答全文をfeedback/analyticsへ複製しない。

## Phase 6 planning constraints

P6-01のcourse profile、P6-02のgrounding quality、P6-03のquality feedback、P6-04のdaily prescriptionは実装済みである。P6-04はcaller-scoped APIとowner-only RLSで処方を読む。direct table mutationをrevokeし、`save_study_prescription`は`auth.uid()`、course ownership/active status、current profile version、各`approved && grounded` Learning Objectを確認する。`start_study_prescription`とdeleteも同じ所有者を確認し、他ユーザーのcourse/object/prescriptionを引数にしても操作できない。trigger helperはpublic executeからrevokeする。local Supabaseで2ユーザーのselect、start/delete、foreign course RPC、profile version偽装、direct user ID偽装、rated-answer後の同期を実測した。

処方の入力fingerprintにはprofile/review/objectの安全な構造値だけを使い、PDF本文、source excerpt全文、問題/回答、パスワード、tokenを保存・ログ出力しない。P6-06 Product Eventもraw PDF本文、全文回答、患者情報、API keyを保存しない。以降の新規tableでは新しいmigration、所有者限定RLS、Zod validation、削除方針、cross-tenant testを必須とする。詳細は[PHASE6_SPEC.md](PHASE6_SPEC.md)と[METRICS.md](METRICS.md)を参照する。

## Controls implemented in Phase 6 P6-06

- `product_events` has owner-only select RLS and no `authenticated` direct insert, update, or delete privilege. The browser sends interaction observations only through `/api/product-events`; the authenticated server derives the user from `auth.uid()` and never accepts a user ID.
- `record_product_event` uses `SECURITY DEFINER`, `set search_path = ''`, fixed typed arguments, event-specific property checks, idempotency, and owner verification for every optional entity ID. Foreign course/document/Knowledge Item/Learning Object/prescription/session/review-log/feedback IDs are rejected.
- Zod and SQL both reject non-allowlisted or nested properties, PII-like keys, URLs, content, answers, comments, goals, credentials, IP/user-agent/fingerprint/cookies. Internal tracking logs retain only event name and coarse error category.
- Raw events are first-party only, retained for 180 days, deleted with the user, and purged only by `service_role`. There is no external analytics provider, cookie, fingerprint, or client-exposed service-role key.
- Activation/retention/WVRR APIs are caller-scoped and accept no user ID. Aggregate metrics and purge are service-role-only; no general-user event browser or admin analytics UI exists.

## Threats

主な脅威はIDOR、公開bucket、service key漏洩、悪意あるPDF、prompt injection、署名URL漏洩、AIによる根拠なし生成、ユーザー編集の上書き、機密ログである。RLSを最終認可境界とし、UIの非表示だけに依存しない。
## Controls implemented in Phase 6 P6-05

- The dashboard route authenticates the caller and accepts only an optional course UUID, never a user ID. The server repository uses the caller-scoped Supabase client, so all source reads remain subject to existing owner-only RLS. A foreign course UUID is rejected with a user-safe not-found response and yields no summary.
- The dashboard has no `SECURITY DEFINER` RPC, no service-role client, and no direct mutation path. Prescription start/recalculation, session operations, feedback, and grounding continue through their existing owner-checking endpoints/RPCs.
- Dashboard aggregation selects only operational metadata. It excludes raw PDF text, excerpts, prompts, answers, learner answers, comments, passwords, tokens, and secret keys. Recent history is bounded (sessions: 12; logs: 500).
- Fresh local reset plus P6-02/P6-03/P6-04 two-user verification re-checks the underlying Storage, grounding, feedback, prescription, session, and RPC ownership boundaries. See [P6_05_DASHBOARD_VERIFICATION.md](P6_05_DASHBOARD_VERIFICATION.md).

## P6-07 controls

## P6-P1-01 medical taxonomy controls

- Registry rows are authenticated-select/active-only. Browser mutation is revoked; only server-held service role may administer lifecycle state.
- Assignment table exposes owner-only select. All mutation uses `auth.uid()` fixed-search-path RPCs that re-check Knowledge Item/course ownership, `learning_mode = medicine`, active `medical-v1` term, role rules, and primary uniqueness.
- RPCs accept no user ID. Cross-user Knowledge Item/assignment/course IDs, direct forged inserts, inactive terms, and unrequested primary replacement are rejected and covered by local two-user tests.
- Assignments and Product Events store only taxonomy metadata. PDF text, excerpt, prompt, answer, learner response, patient data, credentials, and Storage paths are not copied.

Onboarding state has owner-only select and no direct authenticated mutation grant. Its state/reservation/reconciliation RPCs use `auth.uid()`, `search_path = ''`, no user ID argument, and reject foreign or non-sample Course links. The sample route accepts only the SHA-256 verified repository template, writes through the caller-scoped client to the existing private owner Storage path, and never exposes a service-role key. Two-user local verification covers state, Course, Document, Learning Object, Storage, and foreign event/RPC denial.

## P6-P1-02 Question Router controls

- Preview and generation derive the user from server-side Supabase Auth and load the Knowledge Item through RLS. No user ID is accepted from the browser.
- `question_route_decisions` requires matching `auth.uid()`, owned course, and owned Knowledge Item for select/insert/update. Cross-user decision, object, taxonomy RPC, Grounding RPC, and signed PDF URL access are tested in both directions.
- Only confirmed taxonomy or a suggested `deterministic_backfill` is effective. Rejected and unsafe suggested assignments cannot steer generation.
- Approved, user-edited, user-confirmed, and reviewed Learning Objects are never overwritten. Explicit regeneration creates an unapproved candidate.
- Router events use an event-specific primitive allowlist and never contain PDF/source text, prompts, answers, user answers, paths, credentials, or arbitrary error text. Event failure cannot fail generation.

## P6-P1-03 Cause/Effect controls

- Cause/Effect uses the existing owner-scoped `learning_objects` table, RLS, provenance trigger, private Storage bucket, and short-lived signed URL route. The browser supplies neither a user ID nor a service-role credential.
- The shape constraint forbids partial Cause/Effect rows and forbids cause/effect fields on Atomic/Cloze. `generation_provenance` is bounded metadata and excludes PDF/source text, prompts, answers, user answers, paths, and secrets.
- PDF text remains untrusted data. Taxonomy never proves causation: explicit cause/effect support, one causal marker, direction/answer agreement, and association-only/multiple-claim rejection are checked before approval and by Grounding.
- Weak or ambiguous causal objects cannot enter `create_study_session`, which still requires owner, `approved`, and `grounded`. Foreign revalidation, session insertion, source mixing, route decision, and signed URL access are denied in both user directions.
- Existing Product Event names are reused with `question_type = cause_effect`; event failure cannot roll back generation, approval, Grounding, review, or FSRS state.

## P6-P1-04 Compare/Contrast controls

- Compare/Contrast stays in the existing owner-scoped Learning Object, route-decision, private Storage, signed-URL, and approval model. Route/API inputs contain no user ID; service-role credentials remain server maintenance only.
- Database and Zod shape validation require two distinct subjects, allowed shared axes, exact structured point keys, bounded scope, and compatible mode. Non-comparison rows cannot carry comparison fields.
- PDF text remains untrusted. Taxonomy does not prove a comparison; subject, axis, similarity, difference, distinguishing feature, and answer-leak checks must pass against owned document chunks before `approved && grounded` Study access.
- Comparison edits create revisions, set `user_edited`, remove approval, and invalidate Grounding. Automatic generation/regeneration does not overwrite protected content.
- Fresh local Auth users verified bidirectional read/update/delete, Grounding/Feedback/Study RPC, route user-ID forgery, source provenance, and private signed-URL denial. Existing content-free Product Events accept only type/version/reason metadata and fail independently.
