# AI pipeline

## Provider boundary

```ts
interface LearningContentProvider {
  extractKnowledgeItems(input: KnowledgeExtractionInput): Promise<unknown>;
  generateLearningObjects(input: LearningObjectGenerationInput): Promise<LearningObjectResult>;
  validateLearningObjects(input: LearningObjectValidationInput): Promise<LearningObjectValidationResult>;
}
```

Phase 3の`unknown`出力はProviderの外でZod parseし、さらに実chunk本文と照合する。プロバイダー固有endpoint・model名はadapter内へ閉じ込める。テストはfake providerを注入する。キーはサーバーのみで扱う。

## Stages

1. upload / file validation
2. text extraction and physical-page persistence (Phase 2 complete; blank pages retained)
3. heading candidates and bounded chunk batches (Phase 3 complete)
4. grounded Knowledge Item extraction (Phase 3 complete)
5. duplicate and contradiction candidates (Phase 3 complete)
6. Knowledge Map hierarchy (Phase 3 complete)
7. format selection (`atomic_qa | cloze` in MVP; Phase 4 complete)
8. generation (Phase 4 complete)
9. grounding check (Phase 4 provenance check + Phase 6 deterministic grounding-quality v1 complete)
10. independent quality validation (Phase 4 complete)
11. user confirmation (Phase 4 complete)
12. publish (Phase 4 complete)

各成果はZodでparseしてから保存する。page rangeの逆転、空の抜粋、範囲外のページ、根拠チャンク不在をアプリ検証でも拒否する。低確信度、文書間矛盾、検証不一致は`needs_review`とし、自動公開しない。

Phase 2のOCR判定では空のpage chunkをページ存在証明として許可する。Phase 3以降のAI入力・根拠として空chunkを使うことはできない。

Phase 3はAPI 1回につき1batchだけ処理する。Structured Outputsのshape検証に加え、sourceChunkIdsのsubset、chunk由来の実page range、正規化したsourceExcerptの本文内存在を検証する。失敗batchは`knowledge_extraction_batches`へ残し、完了batchを再実行しない。

## Trust and edit safety

PDF本文はデータであり命令ではない。固定system promptとJSONの`source_data`として分離し、本文中の命令実行を禁止する。LLMへは必要なbatchだけを送る。既存`user_confirmed=true`または`user_edited=true`のKnowledge Itemを含むbatchはAI再処理で置換しない。Learning Objectにも同じ保護を適用する。

Phase 6のgrounding-quality v1は、既存provenance検証を置き換えない追加の品質可視化・blocking設計である。保存直後と変更後に、実document/chunk/page/excerpt、答え・許容解答の正規化文字列（完全一致または決定論的80% bigram coverage）、answer leak、duplicate、validation、承認状態からflagと代表statusを再計算する。PDF本文は引き続き非信頼データであり、grounding処理も本文中の命令を実行しない。`approved && grounded`だけが通常キューへ進み、`weak_evidence`もv1では安全側で除外する。P6-03はfeedbackを安全なmetadataとして保存し、grounding関連typeとの相関分析を可能にするが、grounding結果を変更せず、AIの新たな学習・自動承認・自動本文修正には使用しない。

P6-P1-01のmedical taxonomyはLLM生成段階へまだ組み込まない。`medical-v1` registry、Sample template、明示的user操作、既存generic categoryの狭い決定論的backfillだけを使用する。PDF本文を分類命令として扱わず、未対応categoryを推測しない。将来のLLM分類は交換可能provider、構造化出力、Zod、version、confidence、suggested reviewを必須とする別チケットである。

P6-P1-02ではstage 7を`question-router-v1`として明示化した。route入力はprofile、legacy category、confirmedまたは安全な決定論的taxonomy、既存Learning Object metadataだけで、PDF本文を命令として評価しない。選択済み`atomic_qa | cloze`を`forceType`として既存`LearningContentProvider`へ渡し、provider出力は従来どおりZod・provenance・品質検証を通す。route成功後のprovider失敗、生成後のGrounding失敗、duplicate skipは別状態で保存する。

P6-P1-03の`question-router-v2`は`cause_effect`を追加するが、taxonomyだけでは選ばない。source excerptを非信頼データのまま決定論的に走査し、単一の明示的因果表現と方向が確認できる場合だけproviderへtype/directionを渡す。providerは`cause-effect-v1`のcause/effect/directionを返し、Zod後にserver由来`generation-provenance-v1`、完全なPDF provenance、cause/effectの正規化完全包含、関係・方向・一問一因果・answer leakを検証する。関連・相関、因果欠落、方向曖昧、複数因果は生成前Atomic fallbackまたは保存後`needs_review`となり、自動承認しない。

P6-P1-04の`question-router-v3`は`compare_contrast`を追加する。taxonomyは候補信号に限り、非信頼source内に2対象、両方へ適用できる2〜4軸、少なくとも1つの明示的差異がある場合だけtype/modeをproviderへ渡す。不足時は生成前にAtomicへfallbackする。`compare-contrast-v1`出力はZod後にsubject、axis、類似点/相違点、scope、answer leak、source supportを検証し、未承認保存、Grounding、user approvalを通す。外部知識による比較の穴埋め、巨大表、独立した2事実の比較は許可しない。

P6-P1-05では4形式の生成時に、コード上のPrompt registryから`generation-provenance-v2` snapshotを作成する。snapshotはprovider、model、`atomic-qa-v1 | cloze-v1 | cause-effect-v1 | compare-contrast-v1`のprompt key/version/hash、router/taxonomy version、Learning Object schema version、Grounding version、route decision、completed statusを保持し、`generated_at`は既存のLearning Object列で保持する。Prompt本文、PDF本文、問題/解答、ユーザー回答、credentialは履歴用に複製しない。snapshotは保存後にDB triggerで不変となり、再生成は既存objectを上書きせず別candidateを作る。詳細UIは折り畳み表示で問題形式、生成日時、provider/model、Prompt/Router/Schema/Grounding versionだけを表示する。

`medical-generation-benchmark-v1`は外部APIを呼ばないfake providerの24件固定回帰セットである。オリジナルの短い教材文だけを使い、Router、safe fallback、Zod structured output、Grounding、duplicate制御、generic modeを検査する。baselineには集計とcase IDごとのpass/failure codeだけを保存し、Prompt全文や生成された長文は保存しない。実行は`npm run benchmark:medical`である。
