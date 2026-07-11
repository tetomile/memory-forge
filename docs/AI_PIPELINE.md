# AI pipeline

## Provider boundary

```ts
interface LearningContentProvider {
  extractKnowledgeItems(input: ExtractionInput): Promise<KnowledgeItemResult>;
  generateLearningObjects(input: LearningObjectGenerationInput): Promise<LearningObjectResult>;
  validateLearningObjects(input: LearningObjectValidationInput): Promise<LearningObjectValidationResult>;
}
```

プロバイダー固有SDK・model名・retryはadapter内へ閉じ込める。テストはfake providerを注入する。キーはサーバーのみで扱う。

## Stages

1. upload / file validation
2. text extraction and physical-page persistence (Phase 2 complete; blank pages retained)
3. heading detection and semantic chunks (Phase 3)
4. Knowledge Item extraction
5. duplicate and contradiction detection
6. Knowledge Map
7. format selection (`atomic_qa | cloze` in MVP)
8. generation
9. grounding check
10. independent quality validation
11. user confirmation
12. publish

各成果はZodでparseしてから保存する。page rangeの逆転、空の抜粋、範囲外のページ、根拠チャンク不在をアプリ検証でも拒否する。低確信度、文書間矛盾、検証不一致は`needs_review`とし、自動公開しない。

Phase 2のOCR判定では空のpage chunkをページ存在証明として許可する。Phase 3以降のAI入力・根拠として空chunkを使うことはできない。

## Trust and edit safety

PDF本文はデータであり命令ではない。system/developer promptと区切り、命令実行を依頼しない。LLMへは必要なチャンクだけを送る。既存`user_edited=true`のLearning Objectは通常jobの更新対象から除外し、明示的な再生成操作には確認と新しいversion/auditを要求する。
