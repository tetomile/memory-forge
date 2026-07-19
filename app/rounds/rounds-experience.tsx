"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  BrainCircuit,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  ExternalLink,
  Pencil,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import {
  localizeRoundConcept,
  localizeRoundEvidence,
  localizeRoundPhase,
  type RoundLocale,
} from "@/features/rounds/case";
import { scheduleApprovedRoundCandidates, type ScheduledRoundCandidate } from "@/features/rounds/local-fsrs";
import {
  ROUND_CASE_ID,
  roundApiResponseSchema,
  type PublicRoundPhase,
  type RoundApiResponse,
  type RoundMode,
  type RoundReviewCandidate,
} from "@/features/rounds/schema";
import styles from "@/app/rounds/rounds.module.css";

type Screen = "intro" | "round" | "after-action" | "scheduled";
type CandidateDecision = "pending" | "editing" | "approved" | "rejected";
type CandidateDraft = { candidate: RoundReviewCandidate; decision: CandidateDecision; prompt: string; answer: string };

const ROUND_COPY = {
  en: {
    home: "Memory Forge home",
    buildWeek: "Build Week · Education",
    language: "Language",
    introEyebrow: "Memory Forge: Rounds · Build Week demo",
    introTitle: "Every mistake becomes",
    introAccent: "future practice.",
    introLead: "Reason through one synthetic emergency in about three minutes. See what you recognized, what you missed, and turn the miss—not the whole conversation—into source-grounded FSRS practice.",
    educational: "For educational demonstration only.",
    safety: "This synthetic case is not clinical advice and does not represent a real patient. Do not enter PHI or other identifiable information.",
    evaluationMode: "Evaluation mode",
    liveMode: "Live Mode",
    liveDetail: "GPT-5.6 Sol structured evaluation",
    notConfigured: "Not configured",
    fallbackMode: "Fallback Mode",
    fallbackDetail: "Verified deterministic fixture · no API call",
    start: "Start a Round",
    microcopy: "No Memory Forge account. No upload. About 3 minutes.",
    casePreview: "Case preview",
    syntheticCase: "Synthetic case 01",
    chestPain: "ED · Chest pain",
    chiefConcern: "Chief concern",
    casePreviewTitle: "Abrupt chest pain\nradiating to the back",
    rightArm: "R arm",
    leftArm: "L arm",
    previewFooter: "One response changes the next question.",
    afterAction: "After-action review",
    afterTitle: "Keep the reasoning.",
    afterAccent: "Repair the misses.",
    clinicalDecisions: "clinical decisions",
    verifiedFallback: "Verified Fallback",
    recognized: "Recognized",
    missing: "Missing",
    unsafe: "Unsafe",
    unsupported: "Unsupported",
    unsafeUnsupported: "Unsafe / unsupported",
    noneRecognized: "No concepts were recognized consistently.",
    noneMissing: "No unresolved expected concepts.",
    noneUnsafe: "No unsafe or unsupported claim was flagged.",
    futureCandidates: "Future practice candidates",
    candidateTitle: "Approve only what belongs in review.",
    approved: "approved",
    noCandidates: "No unresolved miss produced a grounded review candidate. Nothing will be scheduled.",
    restart: "Restart",
    addToFsrs: "Add approved to FSRS",
    queueDisclosure: "Public demo queue: stored only in this browser session. No account review log or cloud record is created.",
    roundComplete: "Round complete",
    scheduled: "Scheduled for future review",
    scheduledLead: "You did not get another lecture. The specific misses you approved are now future practice.",
    groundedReview: "Grounded review",
    fsrsState: "FSRS state",
    sourceGrounded: "source-grounded",
    runAgain: "Run it again",
    backToMemoryForge: "Back to Memory Forge",
    finalMessage: "Every mistake becomes future practice.",
    round: "Round 01",
    phase: "Phase",
    clinicalRisk: "Clinical risk meter",
    riskState: "Deterministic simulation state—not a patient risk score.",
    railSafety: "Synthetic educational case—not clinical advice. Do not enter PHI.",
    evaluated: "Evaluated",
    awaiting: "Awaiting response",
    patientUpdate: "Patient update",
    attendingPrompt: "Attending prompt · fixed case",
    clinicalReasoning: "Your clinical reasoning",
    placeholder: "Think aloud: differential, first actions, and what you would avoid…",
    freeText: "Free text · English demo",
    demoHint: "Need a fast path? Load the prewritten response for this phase, then submit it.",
    loadDemo: "Load demo response",
    evaluating: "Evaluating meaning…",
    commit: "Commit response",
    comparison: "is comparing your response with fixed evidence.",
    retry: "Retry",
    useFallback: "Use Fallback",
    structured: "Structured evaluation",
    confidence: "confidence",
    noneFlagged: "None flagged",
    feedback: "Clinical reasoning feedback",
    evidence: "Grounded evidence",
    source: "source",
    sources: "sources",
    noEvidence: "No evidence ID was accepted for this response.",
    complete: "Complete Round",
    continue: "Continue",
    nextPhase: "Next phase",
    question: "Question",
    answer: "Answer",
    grounding: "Grounding",
    approve: "Approve",
    edit: "Edit",
    done: "Done",
    reject: "Reject",
    states: { critical: "Critical", high: "High", guarded: "Guarded", controlled: "Controlled" },
    errors: { invalid: "The evaluation could not be validated.", request: "The evaluation request failed. Retry once or switch to Fallback Mode.", generic: "The answer could not be evaluated safely. Retry or use Fallback Mode." },
  },
  ja: {
    home: "Memory Forge トップ",
    buildWeek: "Build Week · Education",
    language: "言語",
    introEyebrow: "Memory Forge: Rounds · Build Week デモ",
    introTitle: "間違いを、",
    introAccent: "次の練習へ。",
    introLead: "約3分で、合成された救急症例を考えます。できていたこと・見落としたことを確認し、会話全体ではなく見落としだけを根拠付きFSRS復習へつなげます。",
    educational: "教育デモ専用です。",
    safety: "この合成症例は臨床助言ではなく、実在の患者を表すものではありません。PHIやその他の個人を特定できる情報は入力しないでください。",
    evaluationMode: "評価モード",
    liveMode: "Live モード",
    liveDetail: "GPT-5.6 Sol による構造化評価",
    notConfigured: "未設定",
    fallbackMode: "フォールバックモード",
    fallbackDetail: "検証済みの決定論的fixture · API呼び出しなし",
    start: "Rounds を始める",
    microcopy: "Memory Forgeアカウント不要。アップロード不要。約3分。",
    casePreview: "症例プレビュー",
    syntheticCase: "合成症例 01",
    chestPain: "救急外来 · 胸痛",
    chiefConcern: "主訴",
    casePreviewTitle: "背部へ放散する\n突然の胸痛",
    rightArm: "右上肢",
    leftArm: "左上肢",
    previewFooter: "一つの回答が、次の質問を変えます。",
    afterAction: "振り返り",
    afterTitle: "考えた過程を残し、",
    afterAccent: "見落としを補う。",
    clinicalDecisions: "回の臨床判断",
    verifiedFallback: "検証済みフォールバック",
    recognized: "認識できたこと",
    missing: "見落とし",
    unsafe: "安全性の懸念",
    unsupported: "根拠不足の主張",
    unsafeUnsupported: "安全性・根拠の問題",
    noneRecognized: "一貫して認識できた概念はありません。",
    noneMissing: "未解決の期待概念はありません。",
    noneUnsafe: "安全性または根拠の問題は検出されませんでした。",
    futureCandidates: "次の練習候補",
    candidateTitle: "復習に入れる内容だけを承認してください。",
    approved: "件を承認",
    noCandidates: "未解決の見落としから、根拠付き復習候補は作られませんでした。予定化は行いません。",
    restart: "やり直す",
    addToFsrs: "承認済みをFSRSへ追加",
    queueDisclosure: "公開デモのキューは、このブラウザセッション内にだけ保存されます。アカウントの学習記録やクラウド記録は作成されません。",
    roundComplete: "Rounds 完了",
    scheduled: "将来の復習に予定化しました",
    scheduledLead: "もう一度説明を読むのではありません。承認した見落としだけが、次の練習になります。",
    groundedReview: "根拠付き復習",
    fsrsState: "FSRS状態",
    sourceGrounded: "根拠付き",
    runAgain: "もう一度行う",
    backToMemoryForge: "Memory Forgeへ戻る",
    finalMessage: "間違いを、次の練習へ。",
    round: "Rounds 01",
    phase: "フェーズ",
    clinicalRisk: "臨床リスクメーター",
    riskState: "決定論的なシミュレーション状態であり、患者リスクスコアではありません。",
    railSafety: "合成教育症例であり、臨床助言ではありません。PHIを入力しないでください。",
    evaluated: "評価済み",
    awaiting: "回答待ち",
    patientUpdate: "症例の更新",
    attendingPrompt: "指導医の質問 · 固定症例",
    clinicalReasoning: "あなたの臨床推論",
    placeholder: "鑑別、最初の対応、避けるべきことを考えながら書いてください…",
    freeText: "自由記述 · 日本語デモ",
    demoHint: "すぐに試したい場合は、このフェーズの例文を読み込み、送信してください。",
    loadDemo: "例文を読み込む",
    evaluating: "意味を評価しています…",
    commit: "回答を送信",
    comparison: "が、固定された根拠と回答を照合しています。",
    retry: "再試行",
    useFallback: "フォールバックを使う",
    structured: "構造化評価",
    confidence: "信頼度",
    noneFlagged: "該当なし",
    feedback: "臨床推論へのフィードバック",
    evidence: "根拠",
    source: "件の出典",
    sources: "件の出典",
    noEvidence: "この回答で受理された根拠IDはありません。",
    complete: "Roundsを完了する",
    continue: "続ける",
    nextPhase: "次のフェーズ",
    question: "質問",
    answer: "回答",
    grounding: "根拠",
    approve: "承認",
    edit: "編集",
    done: "完了",
    reject: "却下",
    states: { critical: "緊急", high: "高い", guarded: "注意", controlled: "安定" },
    errors: { invalid: "評価結果を安全に確認できませんでした。", request: "評価リクエストに失敗しました。一度再試行するかFallbackモードへ切り替えてください。", generic: "回答を安全に評価できませんでした。再試行するかFallbackモードを使ってください。" },
  },
} as const;

type RoundsCopy = (typeof ROUND_COPY)[RoundLocale];

export function RoundsExperience(props: {
  caseTitle: string;
  caseSubtitle: string;
  initialPhase: PublicRoundPhase;
  liveAvailable: boolean;
}) {
  const [locale, setLocale] = useState<RoundLocale>("en");
  const [screen, setScreen] = useState<Screen>("intro");
  const [mode, setMode] = useState<RoundMode>(props.liveAvailable ? "live" : "fallback");
  const [sessionId, setSessionId] = useState("");
  const [phase, setPhase] = useState(props.initialPhase);
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<RoundApiResponse | null>(null);
  const [history, setHistory] = useState<RoundApiResponse[]>([]);
  const [risk, setRisk] = useState(72);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<CandidateDraft[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledRoundCandidate[]>([]);

  useEffect(() => {
    if (screen !== "round") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [screen]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const copy = ROUND_COPY[locale];
  const displayedPhase = localizeRoundPhase(phase, locale);
  const displayedResult = result ? localizeRoundResponse(result, locale) : null;
  const elapsedSeconds = startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1_000));
  const riskLabel = risk >= 80 ? copy.states.critical : risk >= 60 ? copy.states.high : risk >= 35 ? copy.states.guarded : copy.states.controlled;
  const overall = useMemo(() => summarizeHistory(history, locale), [history, locale]);

  function startRound() {
    setSessionId(crypto.randomUUID());
    setPhase(props.initialPhase);
    setAnswer("");
    setResult(null);
    setHistory([]);
    setRisk(72);
    setStartedAt(Date.now());
    setNow(Date.now());
    setError(null);
    setDrafts([]);
    setScheduled([]);
    setScreen("round");
  }

  async function submitAnswer() {
    if (!sessionId || answer.trim().length < 2 || loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/rounds/evaluate", {
        method: "POST",
        headers: { "content-type": "application/json", "x-rounds-locale": locale },
        body: JSON.stringify({
          case_id: ROUND_CASE_ID,
          phase_id: phase.id,
          mode,
          session_id: sessionId,
          answer,
        }),
      });
      const body: unknown = await response.json().catch(() => null);
      const parsed = roundApiResponseSchema.safeParse(body);
      if (!response.ok || !parsed.success) {
        const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
          ? body.error
          : copy.errors.invalid;
        setError(locale === "ja" ? copy.errors.generic : message);
        return;
      }
      setResult(parsed.data);
      setHistory((current) => [...current, parsed.data]);
      setRisk((current) => clamp(current + parsed.data.riskDelta, 8, 96));
    } catch {
      setError(copy.errors.request);
    } finally {
      setLoading(false);
    }
  }

  function continueRound() {
    if (!result) return;
    if (!result.nextPhase) {
      const candidates = buildCandidateDrafts(history);
      setDrafts(candidates);
      setScreen("after-action");
      return;
    }
    setPhase(result.nextPhase);
    setAnswer("");
    setResult(null);
    setError(null);
  }

  function updateDecision(id: string, decision: CandidateDecision) {
    setDrafts((current) => current.map((draft) => draft.candidate.id === id ? { ...draft, decision } : draft));
  }

  function updateDraft(id: string, field: "prompt" | "answer", value: string) {
    setDrafts((current) => current.map((draft) => draft.candidate.id === id ? { ...draft, [field]: value } : draft));
  }

  function scheduleApproved() {
    const approved = drafts
      .filter((draft) => draft.decision === "approved")
      .map((draft) => materializeLocalizedDraft(draft, locale))
      .filter((candidate) => candidate.prompt.length > 0 && candidate.answer.length > 0);
    const schedule = scheduleApprovedRoundCandidates(approved, new Date());
    window.sessionStorage.setItem("memory-forge-rounds-queue-v1", JSON.stringify(schedule));
    setScheduled(schedule);
    setScreen("scheduled");
  }

  if (screen === "intro") {
    return (
      <main className={styles.shell} lang={locale}>
        <RoundsHeader locale={locale} onLocaleChange={setLocale} copy={copy} />
        <section className={styles.intro}>
          <div className={styles.introCopy}>
            <p className={styles.eyebrow}>{copy.introEyebrow}</p>
            <h1>{copy.introTitle} <span>{copy.introAccent}</span></h1>
            <p className={styles.lead}>{copy.introLead}</p>
            <div className={styles.safetyNotice} role="note">
              <ShieldAlert size={18} aria-hidden="true" />
              <span><strong>{copy.educational}</strong> {copy.safety}</span>
            </div>
            <fieldset className={styles.modePicker}>
              <legend>{copy.evaluationMode}</legend>
              <label className={mode === "live" ? styles.modeSelected : ""}>
                <input type="radio" name="mode" value="live" checked={mode === "live"} disabled={!props.liveAvailable} onChange={() => setMode("live")} />
                <span><strong>{copy.liveMode}</strong><small>{copy.liveDetail}</small></span>
                {!props.liveAvailable && <em>{copy.notConfigured}</em>}
              </label>
              <label className={mode === "fallback" ? styles.modeSelected : ""}>
                <input type="radio" name="mode" value="fallback" checked={mode === "fallback"} onChange={() => setMode("fallback")} />
                <span><strong>{copy.fallbackMode}</strong><small>{copy.fallbackDetail}</small></span>
              </label>
            </fieldset>
            <button className={styles.primaryButton} type="button" onClick={startRound}>
              {copy.start} <ArrowRight size={18} />
            </button>
            <p className={styles.microcopy}>{copy.microcopy}</p>
          </div>
          <div className={styles.casePreview} aria-label={copy.casePreview}>
            <div className={styles.previewTop}><span>{copy.syntheticCase}</span><span>{copy.chestPain}</span></div>
            <div className={styles.pulseLine}><i /><i /><i /><i /><i /></div>
            <p className={styles.previewLabel}>{copy.chiefConcern}</p>
            <h2>{copy.casePreviewTitle.split("\n").map((line, index) => <span key={line}>{index > 0 && <br />}{line}</span>)}</h2>
            <div className={styles.previewVitals}>
              <span><small>HR</small>104</span><span><small>{copy.rightArm}</small>184/96</span><span><small>{copy.leftArm}</small>154/88</span>
            </div>
            <div className={styles.previewFooter}><BrainCircuit size={17} /> {copy.previewFooter}</div>
          </div>
        </section>
      </main>
    );
  }

  if (screen === "after-action") {
    return (
      <main className={styles.shell} lang={locale}>
        <RoundsHeader locale={locale} onLocaleChange={setLocale} copy={copy} />
        <section className={styles.afterAction}>
          <div className={styles.sectionHeading}>
            <p className={styles.eyebrow}>{copy.afterAction}</p>
            <h1>{copy.afterTitle}<br /><span>{copy.afterAccent}</span></h1>
            <p>{formatDuration(elapsedSeconds, locale)} · {history.length} {copy.clinicalDecisions} · {mode === "live" ? "Live GPT-5.6" : copy.verifiedFallback}</p>
          </div>
          <div className={styles.summaryGrid}>
            <SummaryCard tone="recognized" title={copy.recognized} items={overall.recognized} empty={copy.noneRecognized} />
            <SummaryCard tone="missed" title={copy.missing} items={overall.missed} empty={copy.noneMissing} />
            <SummaryCard tone="unsafe" title={copy.unsafeUnsupported} items={[...overall.unsafe, ...overall.unsupported]} empty={copy.noneUnsafe} />
          </div>
          <div className={styles.candidateHeader}>
            <div><p className={styles.eyebrow}>{copy.futureCandidates}</p><h2>{copy.candidateTitle}</h2></div>
            <span>{drafts.filter((draft) => draft.decision === "approved").length} {copy.approved}</span>
          </div>
          {drafts.length === 0 ? (
            <div className={styles.emptyCandidates}>{copy.noCandidates}</div>
          ) : (
            <div className={styles.candidateList}>
              {drafts.map((draft) => <CandidateEditor key={draft.candidate.id} draft={displayCandidateDraft(draft, locale)} copy={copy} onDecision={updateDecision} onChange={updateDraft} />)}
            </div>
          )}
          <div className={styles.actionBar}>
            <button className={styles.secondaryButton} type="button" onClick={startRound}><RotateCcw size={17} /> {copy.restart}</button>
            <button className={styles.primaryButton} type="button" onClick={scheduleApproved} disabled={!drafts.some((draft) => draft.decision === "approved")}>
              {copy.addToFsrs} <ArrowRight size={17} />
            </button>
          </div>
          <p className={styles.queueDisclosure}>{copy.queueDisclosure}</p>
        </section>
      </main>
    );
  }

  if (screen === "scheduled") {
    return (
      <main className={styles.shell} lang={locale}>
        <RoundsHeader locale={locale} onLocaleChange={setLocale} copy={copy} />
        <section className={styles.scheduledScreen}>
          <div className={styles.scheduledIcon}><CheckCircle2 size={34} /></div>
          <p className={styles.eyebrow}>{copy.roundComplete}</p>
          <h1>{copy.scheduled}</h1>
          <p className={styles.lead}>{copy.scheduledLead}</p>
          <div className={styles.scheduleList}>
            {scheduled.map((item) => {
              const draft = drafts.find((candidate) => candidate.candidate.id === item.candidateId);
              return (
                <div key={item.candidateId}>
                  <span><Clock3 size={16} /> {formatDue(item.dueAt, locale)}</span>
                  <strong>{draft ? displayCandidateDraft(draft, locale).prompt : copy.groundedReview}</strong>
                  <small>{copy.fsrsState}: {item.fsrsState} · {copy.sourceGrounded} · {copy.approved}</small>
                </div>
              );
            })}
          </div>
          <div className={styles.finalActions}>
            <button className={styles.primaryButton} type="button" onClick={startRound}>{copy.runAgain} <RotateCcw size={17} /></button>
            <Link className={styles.secondaryButton} href="/">{copy.backToMemoryForge}</Link>
          </div>
          <p className={styles.finalMessage}>{copy.finalMessage}</p>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.shell} lang={locale}>
      <RoundsHeader locale={locale} onLocaleChange={setLocale} copy={copy} />
      <section className={styles.roundLayout}>
        <aside className={styles.caseRail}>
          <div className={styles.railTop}>
            <span>{copy.round}</span><span className={mode === "live" ? styles.liveBadge : styles.fallbackBadge}>{mode === "live" ? "Live · GPT-5.6" : copy.verifiedFallback}</span>
          </div>
          <p className={styles.eyebrow}>{locale === "ja" ? "合成救急医学教育症例" : props.caseSubtitle}</p>
          <h1>{locale === "ja" ? "急性胸痛：解離かACSか？" : props.caseTitle}</h1>
          <div className={styles.metricRow}><span><Clock3 size={15} /> {formatDuration(elapsedSeconds, locale)}</span><span>{copy.phase} {displayedPhase.phaseNumber} / 5</span></div>
          <div className={styles.progressTrack}><span style={{ width: `${displayedPhase.phaseNumber * 20}%` }} /></div>
          <div className={styles.riskBlock}>
            <div><span>{copy.clinicalRisk}</span><strong>{riskLabel}</strong></div>
            <div className={styles.riskTrack} role="meter" aria-label={copy.clinicalRisk} aria-valuemin={0} aria-valuemax={100} aria-valuenow={risk}><span style={{ width: `${risk}%` }} /></div>
            <small>{copy.riskState}</small>
          </div>
          <div className={styles.railSafety}><ShieldAlert size={16} /><span>{copy.railSafety}</span></div>
        </aside>

        <div className={styles.workspace}>
          <header className={styles.phaseHeader}>
            <div><p>{copy.phase} {displayedPhase.phaseNumber}</p><h2>{displayedPhase.label}</h2></div>
            <span className={styles.caseStatus}>{result ? copy.evaluated : copy.awaiting}</span>
          </header>
          <article className={styles.patientUpdate}>
            <span>{copy.patientUpdate}</span>
            <p>{displayedPhase.patientUpdate}</p>
          </article>
          <section className={styles.questionBlock}>
            <span className={styles.attendingLabel}>{copy.attendingPrompt}</span>
            <h3>{displayedPhase.question}</h3>
            <p>{displayedPhase.promptHint}</p>
          </section>

          {!result ? (
            <div className={styles.answerBlock}>
              <label htmlFor="round-answer">{copy.clinicalReasoning}</label>
              <textarea id="round-answer" value={answer} maxLength={1_200} onChange={(event) => setAnswer(event.target.value)} placeholder={copy.placeholder} disabled={loading} />
              <div className={styles.answerMeta}><span>{copy.freeText}</span><span>{answer.length} / 1,200</span></div>
              <div className={styles.demoAnswerRow}>
                <span>{copy.demoHint}</span>
                <button type="button" onClick={() => setAnswer(displayedPhase.demoAnswer)} disabled={loading}>{copy.loadDemo}</button>
              </div>
              <button className={styles.primaryButton} type="button" onClick={submitAnswer} disabled={answer.trim().length < 2 || loading}>
                {loading ? <><span className={styles.spinner} /> {copy.evaluating}</> : <>{copy.commit} <ChevronRight size={18} /></>}
              </button>
              <div className={styles.liveRegion} role="status" aria-live="polite">{loading ? `${mode === "live" ? "GPT-5.6" : copy.fallbackMode} ${copy.comparison}` : ""}</div>
              {error && (
                <div className={styles.errorBox} role="alert">
                  <AlertTriangle size={18} /><span>{error}</span>
                  <button type="button" onClick={submitAnswer}>{copy.retry}</button>
                  {mode === "live" && <button type="button" onClick={() => { setMode("fallback"); setError(null); }}>{copy.useFallback}</button>}
                </div>
              )}
            </div>
          ) : displayedResult ? (
            <EvaluationPanel result={displayedResult} copy={copy} onContinue={continueRound} />
          ) : null}
        </div>
      </section>
    </main>
  );
}

function RoundsHeader({
  locale,
  onLocaleChange,
  copy,
}: {
  locale: RoundLocale;
  onLocaleChange: (locale: RoundLocale) => void;
  copy: RoundsCopy;
}) {
  return (
    <header className={styles.header}>
      <Link href="/rounds" aria-label={copy.home}><BrandMark /></Link>
      <div className={styles.headerControls}>
        <div className={styles.headerTitle}><span>{copy.buildWeek}</span><strong>Rounds</strong></div>
        <div className={styles.localePicker} role="group" aria-label={copy.language}>
          <button type="button" aria-pressed={locale === "en"} onClick={() => onLocaleChange("en")}>EN</button>
          <button type="button" aria-pressed={locale === "ja"} onClick={() => onLocaleChange("ja")}>日本語</button>
        </div>
      </div>
    </header>
  );
}

function EvaluationPanel({ result, copy, onContinue }: { result: RoundApiResponse; copy: RoundsCopy; onContinue: () => void }) {
  return (
    <section className={styles.evaluation} aria-live="polite">
      <div className={styles.evaluationTop}>
        <div><Sparkles size={17} /><span>{result.modeUsed === "live" ? `${copy.structured} · ${result.model ?? "GPT-5.6"}` : copy.verifiedFallback}</span></div>
        <span>{Math.round(result.evaluation.confidence * 100)}% {copy.confidence}</span>
      </div>
      <div className={styles.signalGrid}>
        <SignalCard icon={<Check size={16} />} title={copy.recognized} tone="recognized" items={result.recognized.map((item) => item.label)} empty={copy.noneFlagged} />
        <SignalCard icon={<BookOpen size={16} />} title={copy.missing} tone="missed" items={result.missed.map((item) => item.label)} empty={copy.noneFlagged} />
        <SignalCard icon={<ShieldAlert size={16} />} title={copy.unsafe} tone="unsafe" items={result.evaluation.unsafe_assumptions} empty={copy.noneFlagged} />
        <SignalCard icon={<AlertTriangle size={16} />} title={copy.unsupported} tone="unsupported" items={result.evaluation.unsupported_claims} empty={copy.noneFlagged} />
      </div>
      <div className={styles.feedback}><span>{copy.feedback}</span><p>{result.evaluation.feedback}</p></div>
      <div className={styles.evidencePanel}>
        <div><p className={styles.eyebrow}>{copy.evidence}</p><span>{result.evidence.length} {result.evidence.length === 1 ? copy.source : copy.sources}</span></div>
        {result.evidence.length === 0 ? <p className={styles.noEvidence}>{copy.noEvidence}</p> : result.evidence.map((evidence) => (
          <article key={evidence.id}>
            <div><strong>{evidence.id}</strong><span>{evidence.locator}</span></div>
            <p>{evidence.excerpt}</p>
            <a href={evidence.url} target="_blank" rel="noreferrer">{evidence.title} <ExternalLink size={13} /></a>
          </article>
        ))}
      </div>
      <button className={styles.primaryButton} type="button" onClick={onContinue}>
        {result.completed ? copy.complete : `${copy.continue} · ${result.nextPhase?.label ?? copy.nextPhase}`} <ArrowRight size={17} />
      </button>
    </section>
  );
}

function SignalCard({ icon, title, tone, items, empty }: { icon: React.ReactNode; title: string; tone: string; items: readonly string[]; empty: string }) {
  return (
    <div className={`${styles.signalCard} ${styles[tone] ?? ""}`}>
      <div>{icon}<strong>{title}</strong><span>{items.length}</span></div>
      {items.length === 0 ? <p>{empty}</p> : <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>}
    </div>
  );
}

function SummaryCard({ title, items, empty, tone }: { title: string; items: readonly string[]; empty: string; tone: string }) {
  return (
    <article className={`${styles.summaryCard} ${styles[tone] ?? ""}`}>
      <div><span>{title}</span><strong>{items.length}</strong></div>
      {items.length ? <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p>{empty}</p>}
    </article>
  );
}

function CandidateEditor(props: {
  draft: CandidateDraft;
  copy: RoundsCopy;
  onDecision: (id: string, decision: CandidateDecision) => void;
  onChange: (id: string, field: "prompt" | "answer", value: string) => void;
}) {
  const { draft, copy } = props;
  return (
    <article className={`${styles.candidate} ${draft.decision === "approved" ? styles.candidateApproved : draft.decision === "rejected" ? styles.candidateRejected : ""}`}>
      <div className={styles.candidateTop}>
        <div><span>{draft.candidate.type.replaceAll("_", " / ")}</span><strong>{draft.candidate.conceptLabel}</strong></div>
        <em>{draft.decision}</em>
      </div>
      {draft.decision === "editing" ? (
        <div className={styles.editFields}>
          <label>{copy.question}<textarea value={draft.prompt} maxLength={500} onChange={(event) => props.onChange(draft.candidate.id, "prompt", event.target.value)} /></label>
          <label>{copy.answer}<input value={draft.answer} maxLength={500} onChange={(event) => props.onChange(draft.candidate.id, "answer", event.target.value)} /></label>
        </div>
      ) : (
        <><h3>{draft.prompt}</h3><p className={styles.candidateAnswer}><span>{copy.answer}</span>{draft.answer}</p></>
      )}
      <p className={styles.candidateRationale}>{draft.candidate.rationale}</p>
      <details className={styles.candidateEvidence}>
        <summary>{copy.grounding} · {draft.candidate.evidence.map((item) => item.id).join(", ")}</summary>
        {draft.candidate.evidence.map((item) => <p key={item.id}>{item.excerpt}</p>)}
      </details>
      <div className={styles.candidateActions}>
        <button type="button" onClick={() => props.onDecision(draft.candidate.id, "approved")} aria-pressed={draft.decision === "approved"}><Check size={15} /> {copy.approve}</button>
        <button type="button" onClick={() => props.onDecision(draft.candidate.id, draft.decision === "editing" ? "pending" : "editing")} aria-pressed={draft.decision === "editing"}><Pencil size={15} /> {draft.decision === "editing" ? copy.done : copy.edit}</button>
        <button type="button" onClick={() => props.onDecision(draft.candidate.id, "rejected")} aria-pressed={draft.decision === "rejected"}><X size={15} /> {copy.reject}</button>
      </div>
    </article>
  );
}

function localizeRoundResponse(result: RoundApiResponse, locale: RoundLocale): RoundApiResponse {
  if (locale === "en") return result;
  return {
    ...result,
    evaluation: {
      ...result.evaluation,
      feedback: result.modeUsed === "fallback" ? localizeFallbackFeedback(result) : result.evaluation.feedback,
    },
    recognized: result.recognized.map((item) => ({ ...item, label: localizeRoundConcept(item.id, locale).label })),
    missed: result.missed.map((item) => ({ ...item, label: localizeRoundConcept(item.id, locale).label })),
    evidence: result.evidence.map((evidence) => localizeRoundEvidence(evidence, locale)),
    reviewCandidates: result.reviewCandidates.map((candidate) => localizeRoundCandidate(candidate, locale)),
    nextPhase: result.nextPhase ? localizeRoundPhase(result.nextPhase, locale) : null,
  };
}

function localizeFallbackFeedback(result: RoundApiResponse): string {
  if (result.evaluation.unsafe_assumptions.length > 0) return "ACSだけを前提に治療へ進む前に立ち止まってください。血管の左右差によって、直近の安全上の優先順位が変わります。";
  if (result.missed.length === 0) return "診断上の緊急性と、症例を前へ進めるための対応をどちらも保てています。";
  if (result.recognized.length === 0) return "まず致死的な鑑別を挙げ、それらを見分ける最初の対応を考えてください。";
  return "重要な優先順位は示せていますが、時間依存性の高い対応が一つ以上、明確になっていません。";
}

function localizeRoundCandidate(candidate: RoundReviewCandidate, locale: RoundLocale): RoundReviewCandidate {
  if (locale === "en") return candidate;
  const concept = localizeRoundConcept(candidate.conceptId, locale);
  return {
    ...candidate,
    conceptLabel: concept.label,
    prompt: concept.review.prompt,
    answer: concept.review.answer,
    explanation: concept.review.explanation,
    rationale: `「${concept.label}」は、このフェーズの回答から確認できませんでした。`,
    evidence: candidate.evidence.map((evidence) => localizeRoundEvidence(evidence, locale)),
  };
}

function displayCandidateDraft(draft: CandidateDraft, locale: RoundLocale): CandidateDraft {
  const localizedCandidate = localizeRoundCandidate(draft.candidate, locale);
  return {
    ...draft,
    candidate: localizedCandidate,
    prompt: draft.prompt === draft.candidate.prompt ? localizedCandidate.prompt : draft.prompt,
    answer: draft.answer === draft.candidate.answer ? localizedCandidate.answer : draft.answer,
  };
}

function materializeLocalizedDraft(draft: CandidateDraft, locale: RoundLocale): RoundReviewCandidate {
  const localizedDraft = displayCandidateDraft(draft, locale);
  return {
    ...localizedDraft.candidate,
    prompt: localizedDraft.prompt.trim(),
    answer: localizedDraft.answer.trim(),
  };
}

function summarizeHistory(history: readonly RoundApiResponse[], locale: RoundLocale) {
  const localizedHistory = history.map((turn) => localizeRoundResponse(turn, locale));
  const recognizedById = new Map(localizedHistory.flatMap((turn) => turn.recognized.map((item) => [item.id, item.label] as const)));
  const missedById = new Map(localizedHistory.flatMap((turn) => turn.missed.map((item) => [item.id, item.label] as const)));
  for (const id of recognizedById.keys()) missedById.delete(id);
  return {
    recognized: [...recognizedById.values()],
    missed: [...missedById.values()],
    unsafe: unique(localizedHistory.flatMap((turn) => turn.evaluation.unsafe_assumptions)),
    unsupported: unique(localizedHistory.flatMap((turn) => turn.evaluation.unsupported_claims)),
  };
}

function buildCandidateDrafts(history: readonly RoundApiResponse[]): CandidateDraft[] {
  const recognized = new Set(history.flatMap((turn) => turn.evaluation.recognized_concepts));
  const candidates = new Map<string, RoundReviewCandidate>();
  for (const turn of history) {
    for (const candidate of turn.reviewCandidates) {
      if (!recognized.has(candidate.conceptId) && !candidates.has(candidate.conceptId)) candidates.set(candidate.conceptId, candidate);
    }
  }
  return [...candidates.values()].slice(0, 3).map((candidate) => ({
    candidate,
    decision: "pending",
    prompt: candidate.prompt,
    answer: candidate.answer,
  }));
}

function unique(values: readonly string[]): string[] { return [...new Set(values)]; }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }
function formatDuration(seconds: number, locale: RoundLocale): string {
  const duration = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return locale === "ja" ? `${duration}` : duration;
}
function formatDue(value: string, locale: RoundLocale): string {
  return new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
