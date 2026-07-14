import type { LearningObjectType } from "@/features/learning/schema";

export const PROMPT_REGISTRY_VERSION = "prompt-registry-v1" as const;

export type PromptRegistryEntry = {
  promptKey: string;
  promptVersion: string;
  questionType: LearningObjectType;
  template: string;
  templateHash: string;
  outputSchemaVersion: "learning-object-v1" | "cause-effect-v1" | "compare-contrast-v1";
};

const entries = [
  {
    promptKey: "atomic-qa-v1",
    promptVersion: "atomic-qa-v1",
    questionType: "atomic_qa",
    template: "Generate exactly one standalone Atomic Q&A. Ask one grounded fact without exposing its answer in the prompt.",
    templateHash: "sha256:76d02d751e76b7c0ef37aa384827562a145ece2f78be0a13cc9dda936ff073ff",
    outputSchemaVersion: "learning-object-v1",
  },
  {
    promptKey: "cloze-v1",
    promptVersion: "cloze-v1",
    questionType: "cloze",
    template: "Generate exactly one Cloze card with one literal {{blank}} and enough grounded sentence context for a unique answer.",
    templateHash: "sha256:ee85442fbf58e1ab87128888d6ea08e8e60ad7412ffcb0006868394269fe7f1a",
    outputSchemaVersion: "learning-object-v1",
  },
  {
    promptKey: "cause-effect-v1",
    promptVersion: "cause-effect-v1",
    questionType: "cause_effect",
    template: "Generate exactly one direct, source-supported Cause/Effect card. Preserve direction and make the answer equal the requested cause or effect.",
    templateHash: "sha256:87fa118f76690107eb7adf5e62b7504a2326ba271cecc010bb6ec6944d40b7f2",
    outputSchemaVersion: "cause-effect-v1",
  },
  {
    promptKey: "compare-contrast-v1",
    promptVersion: "compare-contrast-v1",
    questionType: "compare_contrast",
    template: "Generate exactly one source-supported Compare/Contrast card with two distinct subjects, two to four shared axes, and a bounded structured answer.",
    templateHash: "sha256:fa80b4ba03f86217cfc0b039cbccb583cfb5a16090b59006af5f3f7544617f59",
    outputSchemaVersion: "compare-contrast-v1",
  },
] as const satisfies readonly PromptRegistryEntry[];

export const promptRegistry: Readonly<Record<LearningObjectType, PromptRegistryEntry>> = Object.freeze(
  Object.fromEntries(entries.map((entry) => [entry.questionType, entry])) as Record<LearningObjectType, PromptRegistryEntry>,
);

export const promptRegistryEntries = Object.freeze([...entries]);

export function getPromptRegistryEntry(questionType: LearningObjectType): PromptRegistryEntry {
  return promptRegistry[questionType];
}
