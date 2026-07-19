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

export function RoundsExperience(props: {
  caseTitle: string;
  caseSubtitle: string;
  initialPhase: PublicRoundPhase;
  liveAvailable: boolean;
}) {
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

  const elapsedSeconds = startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1_000));
  const riskLabel = risk >= 80 ? "Critical" : risk >= 60 ? "High" : risk >= 35 ? "Guarded" : "Controlled";
  const overall = useMemo(() => summarizeHistory(history), [history]);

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
        headers: { "content-type": "application/json" },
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
          : "The evaluation could not be validated.";
        setError(message);
        return;
      }
      setResult(parsed.data);
      setHistory((current) => [...current, parsed.data]);
      setRisk((current) => clamp(current + parsed.data.riskDelta, 8, 96));
    } catch {
      setError("The evaluation request failed. Retry once or switch to Fallback Mode.");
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
      .map((draft) => ({ ...draft.candidate, prompt: draft.prompt.trim(), answer: draft.answer.trim() }))
      .filter((candidate) => candidate.prompt.length > 0 && candidate.answer.length > 0);
    const schedule = scheduleApprovedRoundCandidates(approved, new Date());
    window.sessionStorage.setItem("memory-forge-rounds-queue-v1", JSON.stringify(schedule));
    setScheduled(schedule);
    setScreen("scheduled");
  }

  if (screen === "intro") {
    return (
      <main className={styles.shell}>
        <RoundsHeader />
        <section className={styles.intro}>
          <div className={styles.introCopy}>
            <p className={styles.eyebrow}>Memory Forge: Rounds · Build Week demo</p>
            <h1>Every mistake becomes <span>future practice.</span></h1>
            <p className={styles.lead}>Reason through one synthetic emergency in about three minutes. See what you recognized, what you missed, and turn the miss—not the whole conversation—into source-grounded FSRS practice.</p>
            <div className={styles.safetyNotice} role="note">
              <ShieldAlert size={18} aria-hidden="true" />
              <span><strong>For educational demonstration only.</strong> This synthetic case is not clinical advice and does not represent a real patient. Do not enter PHI or other identifiable information.</span>
            </div>
            <fieldset className={styles.modePicker}>
              <legend>Evaluation mode</legend>
              <label className={mode === "live" ? styles.modeSelected : ""}>
                <input type="radio" name="mode" value="live" checked={mode === "live"} disabled={!props.liveAvailable} onChange={() => setMode("live")} />
                <span><strong>Live Mode</strong><small>GPT-5.6 Sol structured evaluation</small></span>
                {!props.liveAvailable && <em>Not configured</em>}
              </label>
              <label className={mode === "fallback" ? styles.modeSelected : ""}>
                <input type="radio" name="mode" value="fallback" checked={mode === "fallback"} onChange={() => setMode("fallback")} />
                <span><strong>Fallback Mode</strong><small>Verified deterministic fixture · no API call</small></span>
              </label>
            </fieldset>
            <button className={styles.primaryButton} type="button" onClick={startRound}>
              Start a Round <ArrowRight size={18} />
            </button>
            <p className={styles.microcopy}>No Memory Forge account. No upload. About 3 minutes.</p>
          </div>
          <div className={styles.casePreview} aria-label="Case preview">
            <div className={styles.previewTop}><span>Synthetic case 01</span><span>ED · Chest pain</span></div>
            <div className={styles.pulseLine}><i /><i /><i /><i /><i /></div>
            <p className={styles.previewLabel}>Chief concern</p>
            <h2>Abrupt chest pain<br />radiating to the back</h2>
            <div className={styles.previewVitals}>
              <span><small>HR</small>104</span><span><small>R arm</small>184/96</span><span><small>L arm</small>154/88</span>
            </div>
            <div className={styles.previewFooter}><BrainCircuit size={17} /> One response changes the next question.</div>
          </div>
        </section>
      </main>
    );
  }

  if (screen === "after-action") {
    return (
      <main className={styles.shell}>
        <RoundsHeader />
        <section className={styles.afterAction}>
          <div className={styles.sectionHeading}>
            <p className={styles.eyebrow}>After-action review</p>
            <h1>Keep the reasoning.<br /><span>Repair the misses.</span></h1>
            <p>{formatDuration(elapsedSeconds)} · {history.length} clinical decisions · {mode === "live" ? "Live GPT-5.6" : "Verified Fallback"}</p>
          </div>
          <div className={styles.summaryGrid}>
            <SummaryCard tone="recognized" title="Recognized" items={overall.recognized} empty="No concepts were recognized consistently." />
            <SummaryCard tone="missed" title="Missed" items={overall.missed} empty="No unresolved expected concepts." />
            <SummaryCard tone="unsafe" title="Unsafe / unsupported" items={[...overall.unsafe, ...overall.unsupported]} empty="No unsafe or unsupported claim was flagged." />
          </div>
          <div className={styles.candidateHeader}>
            <div><p className={styles.eyebrow}>Future practice candidates</p><h2>Approve only what belongs in review.</h2></div>
            <span>{drafts.filter((draft) => draft.decision === "approved").length} approved</span>
          </div>
          {drafts.length === 0 ? (
            <div className={styles.emptyCandidates}>No unresolved miss produced a grounded review candidate. Nothing will be scheduled.</div>
          ) : (
            <div className={styles.candidateList}>
              {drafts.map((draft) => <CandidateEditor key={draft.candidate.id} draft={draft} onDecision={updateDecision} onChange={updateDraft} />)}
            </div>
          )}
          <div className={styles.actionBar}>
            <button className={styles.secondaryButton} type="button" onClick={startRound}><RotateCcw size={17} /> Restart</button>
            <button className={styles.primaryButton} type="button" onClick={scheduleApproved} disabled={!drafts.some((draft) => draft.decision === "approved")}>
              Add approved to FSRS <ArrowRight size={17} />
            </button>
          </div>
          <p className={styles.queueDisclosure}>Public demo queue: stored only in this browser session. No account review log or cloud record is created.</p>
        </section>
      </main>
    );
  }

  if (screen === "scheduled") {
    return (
      <main className={styles.shell}>
        <RoundsHeader />
        <section className={styles.scheduledScreen}>
          <div className={styles.scheduledIcon}><CheckCircle2 size={34} /></div>
          <p className={styles.eyebrow}>Round complete</p>
          <h1>Scheduled for future review</h1>
          <p className={styles.lead}>You did not get another lecture. The specific misses you approved are now future practice.</p>
          <div className={styles.scheduleList}>
            {scheduled.map((item) => {
              const draft = drafts.find((candidate) => candidate.candidate.id === item.candidateId);
              return (
                <div key={item.candidateId}>
                  <span><Clock3 size={16} /> {formatDue(item.dueAt)}</span>
                  <strong>{draft?.prompt ?? "Grounded review"}</strong>
                  <small>FSRS state: {item.fsrsState} · source-grounded · approved</small>
                </div>
              );
            })}
          </div>
          <div className={styles.finalActions}>
            <button className={styles.primaryButton} type="button" onClick={startRound}>Run it again <RotateCcw size={17} /></button>
            <Link className={styles.secondaryButton} href="/">Back to Memory Forge</Link>
          </div>
          <p className={styles.finalMessage}>“Every mistake becomes future practice.”</p>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.shell}>
      <RoundsHeader />
      <section className={styles.roundLayout}>
        <aside className={styles.caseRail}>
          <div className={styles.railTop}>
            <span>Round 01</span><span className={mode === "live" ? styles.liveBadge : styles.fallbackBadge}>{mode === "live" ? "Live · GPT-5.6" : "Verified fallback"}</span>
          </div>
          <p className={styles.eyebrow}>{props.caseSubtitle}</p>
          <h1>{props.caseTitle}</h1>
          <div className={styles.metricRow}><span><Clock3 size={15} /> {formatDuration(elapsedSeconds)}</span><span>Phase {phase.phaseNumber} / 5</span></div>
          <div className={styles.progressTrack}><span style={{ width: `${phase.phaseNumber * 20}%` }} /></div>
          <div className={styles.riskBlock}>
            <div><span>Clinical risk meter</span><strong>{riskLabel}</strong></div>
            <div className={styles.riskTrack} role="meter" aria-label="Clinical risk meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={risk}><span style={{ width: `${risk}%` }} /></div>
            <small>Deterministic simulation state—not a patient risk score.</small>
          </div>
          <div className={styles.railSafety}><ShieldAlert size={16} /><span>Synthetic educational case—not clinical advice. Do not enter PHI.</span></div>
        </aside>

        <div className={styles.workspace}>
          <header className={styles.phaseHeader}>
            <div><p>Phase {phase.phaseNumber}</p><h2>{phase.label}</h2></div>
            <span className={styles.caseStatus}>{result ? "Evaluated" : "Awaiting response"}</span>
          </header>
          <article className={styles.patientUpdate}>
            <span>Patient update</span>
            <p>{phase.patientUpdate}</p>
          </article>
          <section className={styles.questionBlock}>
            <span className={styles.attendingLabel}>Attending prompt · fixed case</span>
            <h3>{phase.question}</h3>
            <p>{phase.promptHint}</p>
          </section>

          {!result ? (
            <div className={styles.answerBlock}>
              <label htmlFor="round-answer">Your clinical reasoning</label>
              <textarea id="round-answer" value={answer} maxLength={1_200} onChange={(event) => setAnswer(event.target.value)} placeholder="Think aloud: differential, first actions, and what you would avoid…" disabled={loading} />
              <div className={styles.answerMeta}><span>Free text · English demo</span><span>{answer.length} / 1,200</span></div>
              <div className={styles.demoAnswerRow}>
                <span>Need a fast path? Load the prewritten response for this phase, then submit it.</span>
                <button type="button" onClick={() => setAnswer(phase.demoAnswer)} disabled={loading}>Load demo response</button>
              </div>
              <button className={styles.primaryButton} type="button" onClick={submitAnswer} disabled={answer.trim().length < 2 || loading}>
                {loading ? <><span className={styles.spinner} /> Evaluating meaning…</> : <>Commit response <ChevronRight size={18} /></>}
              </button>
              <div className={styles.liveRegion} role="status" aria-live="polite">{loading ? `${mode === "live" ? "GPT-5.6" : "Fallback evaluator"} is comparing your response with fixed evidence.` : ""}</div>
              {error && (
                <div className={styles.errorBox} role="alert">
                  <AlertTriangle size={18} /><span>{error}</span>
                  <button type="button" onClick={submitAnswer}>Retry</button>
                  {mode === "live" && <button type="button" onClick={() => { setMode("fallback"); setError(null); }}>Use Fallback</button>}
                </div>
              )}
            </div>
          ) : (
            <EvaluationPanel result={result} onContinue={continueRound} />
          )}
        </div>
      </section>
    </main>
  );
}

function RoundsHeader() {
  return (
    <header className={styles.header}>
      <Link href="/" aria-label="Memory Forge home"><BrandMark /></Link>
      <div><span>Build Week · Education</span><strong>Rounds</strong></div>
    </header>
  );
}

function EvaluationPanel({ result, onContinue }: { result: RoundApiResponse; onContinue: () => void }) {
  return (
    <section className={styles.evaluation} aria-live="polite">
      <div className={styles.evaluationTop}>
        <div><Sparkles size={17} /><span>{result.modeUsed === "live" ? `Structured evaluation · ${result.model ?? "GPT-5.6"}` : "Verified deterministic fallback"}</span></div>
        <span>{Math.round(result.evaluation.confidence * 100)}% confidence</span>
      </div>
      <div className={styles.signalGrid}>
        <SignalCard icon={<Check size={16} />} title="Recognized" tone="recognized" items={result.recognized.map((item) => item.label)} />
        <SignalCard icon={<BookOpen size={16} />} title="Missing" tone="missed" items={result.missed.map((item) => item.label)} />
        <SignalCard icon={<ShieldAlert size={16} />} title="Unsafe" tone="unsafe" items={result.evaluation.unsafe_assumptions} />
        <SignalCard icon={<AlertTriangle size={16} />} title="Unsupported" tone="unsupported" items={result.evaluation.unsupported_claims} />
      </div>
      <div className={styles.feedback}><span>Clinical reasoning feedback</span><p>{result.evaluation.feedback}</p></div>
      <div className={styles.evidencePanel}>
        <div><p className={styles.eyebrow}>Grounded evidence</p><span>{result.evidence.length} source{result.evidence.length === 1 ? "" : "s"}</span></div>
        {result.evidence.length === 0 ? <p className={styles.noEvidence}>No evidence ID was accepted for this response.</p> : result.evidence.map((evidence) => (
          <article key={evidence.id}>
            <div><strong>{evidence.id}</strong><span>{evidence.locator}</span></div>
            <p>{evidence.excerpt}</p>
            <a href={evidence.url} target="_blank" rel="noreferrer">{evidence.title} <ExternalLink size={13} /></a>
          </article>
        ))}
      </div>
      <button className={styles.primaryButton} type="button" onClick={onContinue}>
        {result.completed ? "Complete Round" : `Continue · ${result.nextPhase?.label ?? "Next phase"}`} <ArrowRight size={17} />
      </button>
    </section>
  );
}

function SignalCard({ icon, title, tone, items }: { icon: React.ReactNode; title: string; tone: string; items: readonly string[] }) {
  return (
    <div className={`${styles.signalCard} ${styles[tone] ?? ""}`}>
      <div>{icon}<strong>{title}</strong><span>{items.length}</span></div>
      {items.length === 0 ? <p>None flagged</p> : <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>}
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
  onDecision: (id: string, decision: CandidateDecision) => void;
  onChange: (id: string, field: "prompt" | "answer", value: string) => void;
}) {
  const { draft } = props;
  return (
    <article className={`${styles.candidate} ${draft.decision === "approved" ? styles.candidateApproved : draft.decision === "rejected" ? styles.candidateRejected : ""}`}>
      <div className={styles.candidateTop}>
        <div><span>{draft.candidate.type.replaceAll("_", " / ")}</span><strong>{draft.candidate.conceptLabel}</strong></div>
        <em>{draft.decision}</em>
      </div>
      {draft.decision === "editing" ? (
        <div className={styles.editFields}>
          <label>Question<textarea value={draft.prompt} maxLength={500} onChange={(event) => props.onChange(draft.candidate.id, "prompt", event.target.value)} /></label>
          <label>Answer<input value={draft.answer} maxLength={500} onChange={(event) => props.onChange(draft.candidate.id, "answer", event.target.value)} /></label>
        </div>
      ) : (
        <><h3>{draft.prompt}</h3><p className={styles.candidateAnswer}><span>Answer</span>{draft.answer}</p></>
      )}
      <p className={styles.candidateRationale}>{draft.candidate.rationale}</p>
      <details className={styles.candidateEvidence}>
        <summary>Grounding · {draft.candidate.evidence.map((item) => item.id).join(", ")}</summary>
        {draft.candidate.evidence.map((item) => <p key={item.id}>{item.excerpt}</p>)}
      </details>
      <div className={styles.candidateActions}>
        <button type="button" onClick={() => props.onDecision(draft.candidate.id, "approved")} aria-pressed={draft.decision === "approved"}><Check size={15} /> Approve</button>
        <button type="button" onClick={() => props.onDecision(draft.candidate.id, draft.decision === "editing" ? "pending" : "editing")} aria-pressed={draft.decision === "editing"}><Pencil size={15} /> {draft.decision === "editing" ? "Done" : "Edit"}</button>
        <button type="button" onClick={() => props.onDecision(draft.candidate.id, "rejected")} aria-pressed={draft.decision === "rejected"}><X size={15} /> Reject</button>
      </div>
    </article>
  );
}

function summarizeHistory(history: readonly RoundApiResponse[]) {
  const recognizedById = new Map(history.flatMap((turn) => turn.recognized.map((item) => [item.id, item.label] as const)));
  const missedById = new Map(history.flatMap((turn) => turn.missed.map((item) => [item.id, item.label] as const)));
  for (const id of recognizedById.keys()) missedById.delete(id);
  return {
    recognized: [...recognizedById.values()],
    missed: [...missedById.values()],
    unsafe: unique(history.flatMap((turn) => turn.evaluation.unsafe_assumptions)),
    unsupported: unique(history.flatMap((turn) => turn.evaluation.unsupported_claims)),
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
function formatDuration(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; }
function formatDue(value: string): string {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
