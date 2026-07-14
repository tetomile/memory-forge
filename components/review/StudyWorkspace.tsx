"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Lightbulb, Pause, Play, RotateCcw } from "lucide-react";
import { z } from "zod";
import {
  groundingQualityFlagLabel,
  groundingQualityFlagSchema,
  groundingStatusLabel,
  groundingStatusSchema,
} from "@/features/grounding/quality";
import { LearningObjectFeedback } from "@/components/learning/LearningObjectFeedback";
import { judgeAnswer } from "@/features/review/answer";
import { learningObjectTypeSchema } from "@/features/learning/schema";
import { causeEffectDirectionSchema } from "@/features/cause-effect/schema";
import {
  comparisonAxisSchema,
  comparisonDifferenceSchema,
  comparisonModeSchema,
  comparisonSimilaritySchema,
} from "@/features/compare-contrast/schema";

const objectSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid(),
  courseTitle: z.string(),
  sourceFilename: z.string(),
  type: learningObjectTypeSchema,
  causeEffectDirection: causeEffectDirectionSchema.nullable(),
  cause: z.string().nullable(),
  effect: z.string().nullable(),
  comparisonMode: comparisonModeSchema.nullable(),
  subjectA: z.string().nullable(),
  subjectB: z.string().nullable(),
  comparisonAxes: z.array(comparisonAxisSchema),
  expectedSimilarities: z.array(comparisonSimilaritySchema),
  expectedDifferences: z.array(comparisonDifferenceSchema),
  prompt: z.string(),
  answer: z.string(),
  acceptedAnswers: z.array(z.string()),
  explanation: z.string(),
  hint: z.string().nullable(),
  misconception: z.string().nullable(),
  importance: z.string(),
  sourcePageStart: z.number().int(),
  sourcePageEnd: z.number().int(),
  sourceExcerpt: z.string(),
  groundingStatus: groundingStatusSchema,
  groundingFlags: z.array(groundingQualityFlagSchema),
  groundingCheckedAt: z.string().nullable(),
});
const stateSchema = z
  .object({
    fsrsState: z.enum(["new", "learning", "review", "relearning"]),
    dueAt: z.string(),
    averageResponseTimeMs: z.number().int(),
  })
  .nullable();
const itemSchema = z.object({
  id: z.uuid(),
  position: z.number().int(),
  completedAt: z.string().nullable(),
  object: objectSchema,
  state: stateSchema,
});
const sessionSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid().nullable(),
  mode: z.enum(["today", "new", "review", "course", "minutes_5", "minutes_10"]),
  status: z.enum(["active", "paused", "completed", "abandoned"]),
  timezone: z.string(),
  plannedMinutes: z.number().int(),
  totalItems: z.number().int(),
  completedItems: z.number().int(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  againCount: z.number().int(),
  hardCount: z.number().int(),
  goodCount: z.number().int(),
  easyCount: z.number().int(),
  cardsReviewed: z.number().int(),
  cardsCorrect: z.number().int(),
  cardsForgotten: z.number().int(),
});
const snapshotSchema = z.object({
  session: sessionSchema,
  items: z.array(itemSchema),
});
const dashboardSchema = z.object({
  courses: z.array(z.object({ id: z.uuid(), title: z.string() })),
});

type Snapshot = z.infer<typeof snapshotSchema>;

export function StudyWorkspace() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [courses, setCourses] = useState<Array<{ id: string; title: string }>>(
    [],
  );
  const [courseId, setCourseId] = useState<string>("");
  const [chapter, setChapter] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [hintUsed, setHintUsed] = useState(false);
  const [corrected, setCorrected] = useState<boolean | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    crypto.randomUUID(),
  );
  const [questionStartedAt, setQuestionStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);

  const current =
    snapshot?.items.find((item) => item.completedAt === null) ?? null;
  const automatic =
    current && revealed
      ? judgeAnswer(
          answer,
          current.object.answer,
          current.object.acceptedAnswers,
        )
      : null;
  const elapsedSeconds = snapshot
    ? Math.max(
        0,
        Math.floor(
          (now - new Date(snapshot.session.startedAt).getTime()) / 1000,
        ),
      )
    : 0;
  const remaining = snapshot
    ? Math.max(0, snapshot.session.totalItems - snapshot.session.completedItems)
    : 0;
  const estimatedSeconds = useMemo(() => {
    const average = snapshot?.items
      .map((item) => item.state?.averageResponseTimeMs ?? 45_000)
      .filter((value) => value > 0);
    const perItem =
      average && average.length > 0
        ? average.reduce((sum, value) => sum + value, 0) / average.length
        : 45_000;
    return Math.round((remaining * perItem) / 1000);
  }, [remaining, snapshot]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const sessionId = new URLSearchParams(window.location.search).get(
        "sessionId",
      );
      const requestedCourseId = new URLSearchParams(window.location.search).get(
        "courseId",
      );
      const requestedChapter = new URLSearchParams(window.location.search).get(
        "chapter",
      );
      if (requestedCourseId) setCourseId(requestedCourseId);
      if (requestedChapter) setChapter(requestedChapter);
      const sessionRequest = sessionId
        ? fetch(`/api/study/sessions/${encodeURIComponent(sessionId)}`)
        : fetch("/api/study/sessions");
      void Promise.all([sessionRequest, fetch("/api/study/dashboard")])
        .then(async ([activeResponse, dashboardResponse]) => {
          const activeBody: unknown = await activeResponse
            .json()
            .catch(() => null);
          const dashboardBody: unknown = await dashboardResponse
            .json()
            .catch(() => null);
          const dashboard = dashboardSchema.safeParse(dashboardBody);
          if (sessionId) {
            const snapshot = snapshotSchema.safeParse(activeBody);
            if (snapshot.success) setSnapshot(snapshot.data);
          } else {
            const active = z
              .object({ active: snapshotSchema.nullable() })
              .safeParse(activeBody);
            if (active.success) setSnapshot(active.data.active);
          }
          if (dashboard.success) setCourses(dashboard.data.courses);
        })
        .catch(() => setError("学習データを取得できませんでした"));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function start(mode: z.infer<typeof sessionSchema>["mode"]) {
    setError(null);
    const response = await fetch("/api/study/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode,
        courseId: mode === "course" ? courseId || null : null,
        chapter: mode === "course" ? chapter : null,
      }),
    });
    const body: unknown = await response.json().catch(() => null);
    const parsed = snapshotSchema.safeParse(body);
    if (!response.ok || !parsed.success) {
      setError("学習セッションを開始できませんでした");
      return;
    }
    resetQuestion();
    setSnapshot(parsed.data);
  }

  async function updateStatus(
    status: "active" | "paused" | "completed" | "abandoned",
  ) {
    if (!snapshot) return;
    const response = await fetch(`/api/study/sessions/${snapshot.session.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const body: unknown = await response.json().catch(() => null);
    const parsed = z.object({ session: sessionSchema }).safeParse(body);
    if (!response.ok || !parsed.success) {
      setError("セッション状態を更新できませんでした");
      return;
    }
    setSnapshot((currentSnapshot) =>
      currentSnapshot
        ? { ...currentSnapshot, session: parsed.data.session }
        : currentSnapshot,
    );
  }

  async function submit(rating: "again" | "hard" | "good" | "easy") {
    if (!snapshot || !current) return;
    setError(null);
    const response = await fetch("/api/study/reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sessionId: snapshot.session.id,
        sessionItemId: current.id,
        learningObjectId: current.object.id,
        rating,
        userAnswer: answer,
        userCorrectedJudgement: corrected,
        responseTimeMs: Math.max(0, now - questionStartedAt),
        confidenceLevel: null,
        hintUsed,
        idempotencyKey,
      }),
    });
    const body: unknown = await response.json().catch(() => null);
    if (
      !response.ok ||
      !z.object({ nextDueAt: z.string() }).safeParse(body).success
    ) {
      setError("回答を保存できませんでした");
      return;
    }
    const refreshed = await fetch(`/api/study/sessions/${snapshot.session.id}`);
    const refreshedBody: unknown = await refreshed.json().catch(() => null);
    const parsed = snapshotSchema.safeParse(refreshedBody);
    if (!parsed.success) {
      setError("更新後のセッションを取得できませんでした");
      return;
    }
    if (!parsed.data.items.some((item) => item.completedAt === null)) {
      const completedResponse = await fetch(
        `/api/study/sessions/${snapshot.session.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "completed" }),
        },
      );
      const completedBody: unknown = await completedResponse
        .json()
        .catch(() => null);
      const completed = z
        .object({ session: sessionSchema })
        .safeParse(completedBody);
      setSnapshot(
        completed.success
          ? { ...parsed.data, session: completed.data.session }
          : parsed.data,
      );
      return;
    }
    resetQuestion();
    setSnapshot(parsed.data);
  }

  function resetQuestion() {
    setAnswer("");
    setRevealed(false);
    setHintUsed(false);
    setCorrected(null);
    setIdempotencyKey(crypto.randomUUID());
    setQuestionStartedAt(now);
  }

  async function openSource() {
    if (!current) return;
    const response = await fetch(
      `/api/learning-objects/source?objectId=${encodeURIComponent(current.object.id)}`,
    );
    const body: unknown = await response.json().catch(() => null);
    const parsed = z.object({ url: z.url() }).safeParse(body);
    if (!response.ok || !parsed.success) {
      setError("PDF根拠を開けませんでした");
      return;
    }
    window.open(parsed.data.url, "_blank", "noopener,noreferrer");
  }

  if (!snapshot)
    return (
      <section className="space-y-6">
        <div className="panel p-6">
          <p className="eyebrow">Study modes</p>
          <h2 className="mt-2 text-2xl font-semibold">何を学習しますか？</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            公開済み問題だけを対象にします。回答前に正解は表示されません。
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              className="button-primary"
              onClick={() => void start("today")}
            >
              <Play size={16} /> 今日の復習
            </button>
            <button
              className="button-secondary"
              onClick={() => void start("new")}
            >
              新規問題
            </button>
            <button
              className="button-secondary"
              onClick={() => void start("review")}
            >
              復習問題
            </button>
            <button
              className="button-secondary"
              onClick={() => void start("minutes_5")}
            >
              5分モード
            </button>
            <button
              className="button-secondary"
              onClick={() => void start("minutes_10")}
            >
              10分モード
            </button>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <select
              className="input-field max-w-xs"
              value={courseId}
              onChange={(event) => {
                setCourseId(event.target.value);
                setChapter(null);
              }}
            >
              <option value="">教材を選択</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
            <button
              className="button-secondary"
              disabled={!courseId}
              onClick={() => void start("course")}
            >
              {chapter ? `「${chapter}」を学習` : "特定教材を学習"}
            </button>
          </div>
          {chapter ? (
            <p className="mt-3 text-sm text-[var(--muted)]">
              章別学習: {chapter}
            </p>
          ) : null}
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
      </section>
    );

  if (
    !current ||
    snapshot.session.status === "completed" ||
    snapshot.session.status === "abandoned"
  )
    return (
      <SessionResult snapshot={snapshot} onRestart={() => setSnapshot(null)} />
    );
  const paused = snapshot.session.status === "paused";
  return (
    <section className="space-y-5">
      <div className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="font-semibold">
            問題 {snapshot.session.completedItems + 1} /{" "}
            {snapshot.session.totalItems}
          </span>
          <span className="text-[var(--muted)]">
            残り {remaining}問 · 経過 {formatSeconds(elapsedSeconds)} · 推定{" "}
            {formatSeconds(estimatedSeconds)}
          </span>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-[var(--paper-deep)]">
          <div
            className="h-full bg-[var(--accent)]"
            style={{
              width: `${(snapshot.session.completedItems / snapshot.session.totalItems) * 100}%`,
            }}
          />
        </div>
      </div>
      {paused ? (
        <section className="panel p-8 text-center">
          <Pause className="mx-auto text-[var(--accent-deep)]" />
          <h2 className="mt-3 text-xl font-semibold">セッションを中断中です</h2>
          <button
            className="button-primary mt-5"
            onClick={() => void updateStatus("active")}
          >
            <Play size={16} /> 再開
          </button>
        </section>
      ) : (
        <article className="panel p-6 sm:p-8">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold">
              {questionTypeLabel(current.object.type)}
            </span>
            <button
              className="button-secondary text-xs"
              onClick={() => void updateStatus("paused")}
            >
              <Pause size={14} /> 中断
            </button>
          </div>
          <h2 className="mt-6 text-xl font-semibold leading-8">
            {renderPrompt(current.object.prompt)}
          </h2>
          {current.object.hint && (
            <div className="mt-5">
              {hintUsed ? (
                <p className="rounded-xl bg-[var(--paper-deep)] p-3 text-sm">
                  <Lightbulb className="mr-2 inline" size={15} />
                  {current.object.hint}
                </p>
              ) : (
                <button
                  className="button-secondary"
                  onClick={() => setHintUsed(true)}
                >
                  <Lightbulb size={15} /> ヒントを見る
                </button>
              )}
            </div>
          )}
          <label className="mt-6 block text-sm font-semibold">
            あなたの回答
            <textarea
              className="input-field mt-2 min-h-24 w-full"
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              disabled={revealed}
            />
          </label>
          {!revealed ? (
            <button
              className="button-primary mt-5"
              onClick={() => setRevealed(true)}
            >
              回答を確認
            </button>
          ) : (
            <div className="mt-6 space-y-4 border-t border-[var(--line)] pt-6">
              <div className="rounded-xl bg-[var(--paper-deep)] p-4">
                <p className="text-xs font-semibold text-[var(--muted)]">
                  正解
                </p>
                <p className="mt-1 font-semibold">{current.object.answer}</p>
                {current.object.type === "cause_effect" && (
                  <div className="mt-3 rounded-lg bg-white/70 p-3 text-sm">
                    <p className="text-xs font-semibold text-[var(--muted)]">
                      因果関係 ·{" "}
                      {current.object.causeEffectDirection === "cause_to_effect"
                        ? "原因 → 結果"
                        : "結果 → 原因"}
                    </p>
                    <p className="mt-1">
                      <strong>原因:</strong> {current.object.cause}
                    </p>
                    <p className="mt-1">
                      <strong>結果:</strong> {current.object.effect}
                    </p>
                  </div>
                )}
                {current.object.type === "compare_contrast" && (
                  <ComparisonReveal object={current.object} />
                )}
                <p className="mt-3 text-xs text-[var(--muted)]">あなたの回答</p>
                <p>{answer || "（未回答）"}</p>
                <p className="mt-3 text-xs text-[var(--muted)]">許容解答</p>
                <p>
                  {current.object.acceptedAnswers.length > 0
                    ? current.object.acceptedAnswers.join(" / ")
                    : "なし"}
                </p>
                <p
                  className={`mt-3 text-sm font-semibold ${automatic?.correct ? "text-emerald-700" : "text-amber-700"}`}
                >
                  自動判定: {automatic?.correct ? "一致" : "要確認"}
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    className="button-secondary"
                    onClick={() => setCorrected(true)}
                  >
                    正しいと修正
                  </button>
                  <button
                    className="button-secondary"
                    onClick={() => setCorrected(false)}
                  >
                    誤りと修正
                  </button>
                </div>
                {corrected !== null && (
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    最終FSRS評価は下の4段階で選択します。
                  </p>
                )}
              </div>
              <div>
                <p className="text-sm font-semibold">解説</p>
                <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
                  {current.object.explanation}
                </p>
                {current.object.misconception && (
                  <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                    <strong>間違えやすい点:</strong>{" "}
                    {current.object.misconception}
                  </p>
                )}
              </div>
              <div className="rounded-xl border border-[var(--line)] p-4 text-sm">
                <p className="font-semibold">
                  根拠: {current.object.sourceFilename} · p.
                  {current.object.sourcePageStart}
                  {current.object.sourcePageEnd !==
                  current.object.sourcePageStart
                    ? `–${current.object.sourcePageEnd}`
                    : ""}
                </p>
                <p className="mt-2 text-[var(--muted)]">
                  {current.object.sourceExcerpt}
                </p>
                <p className="mt-3 text-xs font-semibold text-emerald-800">
                  根拠検証:{" "}
                  {groundingStatusLabel(current.object.groundingStatus)}
                </p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  最終検証:{" "}
                  {current.object.groundingCheckedAt
                    ? new Date(
                        current.object.groundingCheckedAt,
                      ).toLocaleString("ja-JP")
                    : "未検証"}
                </p>
                {current.object.groundingFlags.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-amber-900">
                    {current.object.groundingFlags.map((flag) => (
                      <li key={flag}>{groundingQualityFlagLabel(flag)}</li>
                    ))}
                  </ul>
                )}
                <button
                  className="button-secondary mt-3"
                  onClick={() => void openSource()}
                >
                  <ExternalLink size={15} /> PDF該当ページを開く
                </button>
              </div>
              <LearningObjectFeedback
                objectId={current.object.id}
                sourceContext="answer_reveal"
                studySessionId={snapshot.session.id}
              />
              <div className="grid gap-2 sm:grid-cols-4">
                <p className="sm:col-span-4 text-xs text-[var(--muted)]">
                  記憶の評価（Again / Hard / Good / Easy）
                </p>
                {(["again", "hard", "good", "easy"] as const).map((rating) => (
                  <button
                    key={rating}
                    className={
                      rating === "again" ? "button-secondary" : "button-primary"
                    }
                    onClick={() => void submit(rating)}
                  >
                    {rating === "again"
                      ? "Again"
                      : rating === "hard"
                        ? "Hard"
                        : rating === "good"
                          ? "Good"
                          : "Easy"}
                  </button>
                ))}
              </div>
            </div>
          )}
        </article>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </section>
  );
}

function SessionResult({
  snapshot,
  onRestart,
}: {
  snapshot: Snapshot;
  onRestart: () => void;
}) {
  const averageMs = snapshot.items
    .map((item) => item.state?.averageResponseTimeMs ?? 0)
    .filter((value) => value > 0);
  const average = averageMs.length
    ? Math.round(
        averageMs.reduce((sum, value) => sum + value, 0) / averageMs.length,
      )
    : 0;
  const weak = snapshot.items.filter(
    (item) => item.state?.fsrsState === "relearning",
  );
  return (
    <section className="panel p-6 sm:p-8">
      <p className="eyebrow">Session result</p>
      <h2 className="mt-2 text-2xl font-semibold">
        学習セッションを完了しました
      </h2>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <p>
          学習問題数 <strong>{snapshot.session.cardsReviewed}</strong>
        </p>
        <p>
          正答数 <strong>{snapshot.session.cardsCorrect}</strong>
        </p>
        <p>
          Again / Hard / Good / Easy{" "}
          <strong>
            {snapshot.session.againCount} / {snapshot.session.hardCount} /{" "}
            {snapshot.session.goodCount} / {snapshot.session.easyCount}
          </strong>
        </p>
        <p>
          学習時間{" "}
          <strong>
            {formatSeconds(
              Math.floor(
                (new Date(
                  snapshot.session.endedAt ?? snapshot.session.startedAt,
                ).getTime() -
                  new Date(snapshot.session.startedAt).getTime()) /
                  1000,
              ),
            )}
          </strong>
        </p>
        <p>
          平均回答時間{" "}
          <strong>{formatSeconds(Math.floor(average / 1000))}</strong>
        </p>
        <p>
          次回復習予定{" "}
          <strong>
            {snapshot.items
              .map((item) => item.state?.dueAt)
              .filter(Boolean)
              .sort()[0]
              ?.slice(0, 10) ?? "—"}
          </strong>
        </p>
      </div>
      <div className="mt-6 rounded-xl bg-[var(--paper-deep)] p-4">
        <p className="font-semibold">苦手だった項目</p>
        <p className="mt-2 text-sm text-[var(--muted)]">
          {weak.length > 0
            ? weak.map((item) => item.object.prompt).join(" / ")
            : "今回のセッションでAgainになった項目はありません。"}
        </p>
      </div>
      <button className="button-primary mt-6" onClick={onRestart}>
        <RotateCcw size={16} /> 次の学習を始める
      </button>
    </section>
  );
}

function formatSeconds(total: number): string {
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}
function renderPrompt(prompt: string) {
  const segments = prompt.split("{{blank}}");
  return segments.length === 2 ? (
    <>
      {segments[0]}
      <span className="rounded bg-[var(--accent-soft)] px-2 py-1">
        ＿＿＿＿
      </span>
      {segments[1]}
    </>
  ) : (
    prompt
  );
}
function questionTypeLabel(
  type: z.infer<typeof learningObjectTypeSchema>,
): string {
  return type === "atomic_qa"
    ? "Atomic Q&A"
    : type === "cloze"
      ? "Cloze"
      : type === "cause_effect"
        ? "Cause/Effect"
        : "Compare/Contrast";
}

function ComparisonReveal({ object }: { object: z.infer<typeof objectSchema> }) {
  return (
    <div className="mt-3 space-y-3 rounded-lg bg-white/70 p-3 text-sm">
      <p className="text-xs font-semibold text-[var(--muted)]">
        比較 · {object.subjectA} / {object.subjectB}
      </p>
      {object.expectedSimilarities.map((point) => (
        <div className="rounded-lg border border-[var(--line)] p-3" key={`same-${point.axis}`}>
          <p className="text-xs font-semibold">共通点 · {point.axis}</p>
          <p className="mt-1">{point.sharedFeature}</p>
        </div>
      ))}
      {object.expectedDifferences.map((point) => (
        <div className="rounded-lg border border-[var(--line)] p-3" key={`diff-${point.axis}`}>
          <p className="text-xs font-semibold">相違点 · {point.axis}</p>
          <div className="mt-2 space-y-2">
            <p><strong>{object.subjectA}:</strong> {point.subjectAFeature}</p>
            <p><strong>{object.subjectB}:</strong> {point.subjectBFeature}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
