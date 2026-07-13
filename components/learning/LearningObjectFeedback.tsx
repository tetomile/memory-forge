"use client";

import { useCallback, useState } from "react";
import { AlertCircle, Check, LoaderCircle, MessageSquarePlus } from "lucide-react";
import {
  learningObjectFeedbackGroup,
  learningObjectFeedbackTypeLabel,
  type LearningObjectFeedback,
  type LearningObjectFeedbackSourceContext,
  type LearningObjectFeedbackType,
} from "@/features/feedback/schema";
import {
  deleteLearningObjectFeedback,
  listLearningObjectFeedback,
  toggleLearningObjectFeedback,
  updateLearningObjectFeedbackComment,
  validateFeedbackComment,
} from "@/lib/supabase/learning-feedback-client";

const groups: readonly { title: string; types: readonly LearningObjectFeedbackType[] }[] = [
  { title: "良かった点", types: ["good_question", "exam_important"] },
  { title: "難易度・粒度", types: ["too_easy", "too_hard", "too_detailed", "exam_unimportant"] },
  { title: "問題を報告", types: ["ambiguous", "weak_evidence", "wrong", "duplicate"] },
];

export function LearningObjectFeedback({
  objectId,
  sourceContext,
  studySessionId,
  reviewLogId,
  compact = false,
}: {
  objectId: string;
  sourceContext: LearningObjectFeedbackSourceContext;
  studySessionId?: string;
  reviewLogId?: string;
  compact?: boolean;
}) {
  const [feedback, setFeedback] = useState<LearningObjectFeedback[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busyType, setBusyType] = useState<LearningObjectFeedbackType | null>(null);
  const [commentTargetId, setCommentTargetId] = useState<string>("");
  const [comment, setComment] = useState("");
  const [savingComment, setSavingComment] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await listLearningObjectFeedback(objectId);
      setFeedback(rows);
      setCommentTargetId((current) => current && rows.some((row) => row.id === current) ? current : (rows[0]?.id ?? ""));
      setComment((current) => {
        const target = rows.find((row) => row.id === commentTargetId) ?? rows[0];
        return target ? target.optionalComment : current;
      });
      setError(null);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : "フィードバックを読み込めませんでした");
    } finally {
      setLoaded(true);
    }
  }, [commentTargetId, objectId]);

  async function toggle(type: LearningObjectFeedbackType) {
    setBusyType(type);
    try {
      const result = await toggleLearningObjectFeedback({
        objectId,
        feedbackType: type,
        sourceContext,
        ...(studySessionId ? { studySessionId } : {}),
        ...(reviewLogId ? { reviewLogId } : {}),
      });
      if (result.active && result.feedback) {
        setFeedback((current) => [...current.filter((row) => row.feedbackType !== type), result.feedback!]);
        setCommentTargetId(result.feedback.id);
        setComment(result.feedback.optionalComment);
      } else {
        setFeedback((current) => current.filter((row) => row.feedbackType !== type));
        if (feedback.find((row) => row.feedbackType === type)?.id === commentTargetId) {
          setCommentTargetId("");
          setComment("");
        }
      }
      setError(null);
    } catch (toggleError: unknown) {
      setError(toggleError instanceof Error ? toggleError.message : "フィードバックを保存できませんでした。もう一度お試しください。");
    } finally {
      setBusyType(null);
    }
  }

  async function saveComment() {
    if (!commentTargetId) return;
    setSavingComment(true);
    try {
      const updated = await updateLearningObjectFeedbackComment(commentTargetId, validateFeedbackComment(comment));
      setFeedback((current) => current.map((row) => row.id === updated.id ? updated : row));
      setComment(updated.optionalComment);
      setError(null);
    } catch (commentError: unknown) {
      setError(commentError instanceof Error ? commentError.message : "コメントを保存できませんでした。再試行してください。");
    } finally {
      setSavingComment(false);
    }
  }

  async function removeCommentTarget() {
    if (!commentTargetId) return;
    setSavingComment(true);
    try {
      await deleteLearningObjectFeedback(commentTargetId);
      const remaining = feedback.filter((row) => row.id !== commentTargetId);
      setFeedback(remaining);
      setCommentTargetId(remaining[0]?.id ?? "");
      setComment(remaining[0]?.optionalComment ?? "");
      setError(null);
    } catch (deleteError: unknown) {
      setError(deleteError instanceof Error ? deleteError.message : "フィードバックを解除できませんでした。再試行してください。");
    } finally {
      setSavingComment(false);
    }
  }

  const selectedCommentFeedback = feedback.find((row) => row.id === commentTargetId);

  return (
    <details className={`rounded-xl border border-[var(--line)] bg-white/50 ${compact ? "p-3" : "p-4"}`} onToggle={(event) => {
      if (event.currentTarget.open && !loaded) void load();
    }}>
      <summary className="cursor-pointer list-none text-sm font-semibold">
        <span className="inline-flex items-center gap-2"><MessageSquarePlus size={15} />この問題はどうでしたか？</span>
        <span className="ml-2 text-[11px] font-normal text-[var(--muted)]">品質フィードバック（FSRS評価とは別）</span>
      </summary>
      <div className="mt-4 space-y-4">
        {!loaded ? <p className="flex items-center gap-2 text-xs text-[var(--muted)]"><LoaderCircle className="animate-spin" size={14} />読み込み中</p> : <>
          {groups.map((group) => <div key={group.title}>
            <p className={`text-xs font-semibold ${learningObjectFeedbackGroup(group.types[0]!) === "quality" ? "text-amber-900" : "text-[var(--muted)]"}`}>{group.title}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {group.types.map((type) => {
                const active = feedback.some((row) => row.feedbackType === type);
                const busy = busyType === type;
                return <button
                  aria-pressed={active}
                  className={active ? "button-primary min-h-10 px-3 py-2 text-xs" : "button-secondary min-h-10 px-3 py-2 text-xs"}
                  disabled={busyType !== null || savingComment}
                  key={type}
                  type="button"
                  onClick={() => void toggle(type)}
                >{busy ? <LoaderCircle className="animate-spin" size={13} /> : active ? <Check size={13} /> : null}{learningObjectFeedbackTypeLabel[type]}</button>;
              })}
            </div>
          </div>)}
          {feedback.length === 0 ? <p className="text-xs text-[var(--muted)]">項目を選ぶと送信されます。もう一度押すと解除できます。</p> : <details className="rounded-lg bg-[var(--paper-deep)] p-3">
            <summary className="cursor-pointer text-xs font-semibold">任意コメントを追加・編集</summary>
            <div className="mt-3 space-y-3">
              <label className="block text-xs font-semibold">対象
                <select className="form-input mt-1" value={commentTargetId} onChange={(event) => {
                  const nextId = event.target.value;
                  const target = feedback.find((row) => row.id === nextId);
                  setCommentTargetId(nextId);
                  setComment(target?.optionalComment ?? "");
                }}>
                  {feedback.map((row) => <option key={row.id} value={row.id}>{learningObjectFeedbackTypeLabel[row.feedbackType]}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold">コメント（任意・最大1000文字）
                <textarea className="form-input mt-1 min-h-20 resize-y" maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button className="button-secondary min-h-9 px-3 py-1 text-xs" disabled={savingComment || !selectedCommentFeedback} type="button" onClick={() => void saveComment()}>{savingComment ? <LoaderCircle className="animate-spin" size={13} /> : null}コメントを保存</button>
                <button className="button-ghost min-h-9 px-3 py-1 text-xs" disabled={savingComment || !selectedCommentFeedback} type="button" onClick={() => void removeCommentTarget()}>このフィードバックを解除</button>
              </div>
            </div>
          </details>}
        </>}
        {error && <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="alert"><AlertCircle className="mt-0.5 shrink-0" size={14} /><span>{error}</span><button className="underline" type="button" onClick={() => void load()}>再試行</button></div>}
      </div>
    </details>
  );
}
