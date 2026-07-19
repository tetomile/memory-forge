# Memory Forge: Rounds — Build Week scope lock

更新日: 2026-07-19

## Product outcome

公開デモでは登録やPDFアップロードを要求せず、合成された1症例を約3分で完走する。自由回答は意味評価され、見落としが根拠付きの復習候補へ変わる。候補は利用者の `Approve / Edit / Reject` を経て、承認されたものだけが既存のFSRS adapterで初回復習予定を得る。

中心メッセージは **“Every mistake becomes future practice.”** とする。Roundsは医学チャットではなく、決定論的な症例進行と根拠付き想起練習を接続する体験である。

## MVP boundary

### Must

- 未認証で開始できる、権利上安全な合成症例1件
- 最大5 phaseの決定論的な症例状態、分岐、risk、次の質問
- 文字数制限付き自由回答
- GPT-5.6 Sol Responses APIのstrict Structured Outputsによる意味評価
- `recognized / missed / unsafe / unsupported` と有効な根拠IDだけの表示
- Live Mode、明示されたFixture Fallback Mode、timeout、retry、安全なschema failure
- After-action reviewと、根拠付き復習候補1〜3件
- 候補のApprove / Edit / Reject
- 承認された候補だけを既存`ts-fsrs` adapterで予定化
- Desktop / Mobile、keyboard、focus、loading、error通知
- unit / integration / Playwright E2E / production build

### Should

- 経過時間、clinical risk meter、回答に応じた視覚状態
- 3分デモに必要な最小演出
- `aria-live`、十分なfocus表示、touch target

### Cut

複数症例、音声、3D、multiplayer、ranking、SNS、決済、教員管理、大規模な既存画面改修、デモに現れない新機能は実装しない。

## Clinical case and evidence boundary

症例は **Acute chest pain: aortic dissection versus acute coronary syndrome** とし、実在患者情報を含まない。患者状態、phase、質問、医学的根拠、許可されたconcept/action/evidence IDはリポジトリ内のversioned fixtureに固定する。モデルは患者状態、診断、根拠資料を生成しない。

自由回答は非信頼データとして扱う。モデル出力はZodと同一JSON Schemaで検証し、さらに現在phaseのallowlistでconcept ID、action tag、evidence IDを再検証する。未知ID、schema不一致、refusal、timeoutは分岐へ使わず安全に失敗させる。

## AI and deterministic responsibilities

GPT-5.6は自由回答の意味理解、recognized/missing concepts、unsafe assumptions、unsupported claims、根拠候補との対応、短い個別feedback、復習候補案だけを担当する。

決定論的コードはphase、branch、risk、score、next question、elapsed time、ID allowlist、候補状態、FSRS登録条件を担当する。モデルへbranch destination、risk score、FSRS rating/dueを決定させない。

Live Modeは`gpt-5.6-sol`、Responses API、`reasoning.effort: low`、`store: false`、strict `text.format`、短い固定根拠、出力上限を使用する。Fallback Modeはrepository fixtureだけを使い、UIとAPI responseの双方で`fallback`と明示する。通常テストは外部APIを呼ばない。

## Public-demo persistence boundary

未認証デモは個人データをDBへ保存しない。候補の編集・承認状態とFSRS予定は当該ブラウザsessionのlocal stateに限定し、既存`features/review/fsrs.ts`を再利用する。これは公開デモ用の一時キューであり、アカウントの永続キューと偽装しない。既存の認証済みLearning Object、review state、RLS、Storage policyは変更しない。

## Safety and privacy

- Educational use only。診断・患者固有の助言・正確性保証をしない。
- 合成症例だけを使用し、個人情報を入力しない注意を常時表示する。
- AI候補は承認前に予定化しない。
- raw回答、患者情報、根拠excerpt、prompt、secretをProduct Eventや外部analyticsへ送らない。
- API keyはserver-onlyで、`NEXT_PUBLIC_*`へ置かない。

## Cost gate

GPT-5.6 Solは2026-07-19時点で入力 `$5 / 1M tokens`、cached input `$0.50 / 1M tokens`、出力 `$30 / 1M tokens`。Free API tierは非対応で、利用量に応じた従量課金である。実装上限の1 phaseあたり入力約2,000 tokens、出力最大900 tokensで見積もると約`$0.037`、5 phaseで約`$0.185`（retryを除く）。開発・CI・E2Eはfixtureで$0とし、実API smokeは資格情報、利用上限、残予算の確認後だけ行う。

支出はOpenAI Project budget alertとmodel rate limitで監視できるが、budget alertはhard capとして扱わない。目標総額2,000円、絶対上限5,000円を超える可能性があればLive検証を停止する。無料代替は検証済みFallback Modeである。

参照: [GPT-5.6 Sol model and pricing](https://developers.openai.com/api/docs/models/gpt-5.6-sol)、[Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

## Verification and delivery

1. Audit and Scope Lock: 現状、境界、費用、品質基準を固定する。
2. Rounds End-to-End Implementation: 最初の1回答からAAR・FSRS予定までを実装し、unit/integration/E2Eを通す。
3. Winning Submission Package: README、3分demo script、architecture、安全性、実行手順、既存機能との差分を記録する。

公開環境のsmoke testは、Sitesの料金・権限・runtime secret・source write credentialが確認できた場合だけ行う。未実行を成功とは記録しない。
