"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronRight, Circle, LoaderCircle } from "lucide-react";
import { z } from "zod";
import {
  generationPreferenceSchema,
  learnerLevelSchema,
  learningModeSchema,
  medicalExamTypeSchema,
} from "@/features/course-profile/schema";

const courseSchema = z.object({ id: z.uuid(), title: z.string().min(1).max(200) });
const profileSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid(),
  userId: z.uuid(),
  profileVersion: z.number().int().positive(),
  learningMode: learningModeSchema,
  examType: medicalExamTypeSchema,
  learnerLevel: learnerLevelSchema,
  examDate: z.iso.date().nullable(),
  dailyStudyMinutes: z.number().int().min(5).max(720),
  goal: z.string().max(2_000),
  generationPreference: generationPreferenceSchema,
  onboardingCompletedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const responseSchema = z.object({ courses: z.array(courseSchema), profiles: z.array(profileSchema) });

type ProfileResponse = z.infer<typeof responseSchema>;
type FormValues = {
  learningMode: z.infer<typeof learningModeSchema>;
  examType: z.infer<typeof medicalExamTypeSchema>;
  learnerLevel: z.infer<typeof learnerLevelSchema>;
  examDate: string;
  dailyStudyMinutes: number;
  goal: string;
  generationPreference: z.infer<typeof generationPreferenceSchema>;
};

const defaultForm: FormValues = {
  learningMode: "medicine",
  examType: "cbt",
  learnerLevel: "beginner",
  examDate: "",
  dailyStudyMinutes: 30,
  goal: "",
  generationPreference: "balanced",
};

export function CourseStudyProfileOnboarding({ settings = false }: { settings?: boolean }) {
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [courseId, setCourseId] = useState("");
  const [form, setForm] = useState<FormValues>(defaultForm);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const currentProfile = useMemo(
    () => data?.profiles.find((profile) => profile.courseId === courseId) ?? null,
    [courseId, data],
  );

  function applyCourse(nextCourseId: string, source = data) {
    setCourseId(nextCourseId);
    const profile = source?.profiles.find((item) => item.courseId === nextCourseId);
    setForm(profile ? formFromProfile(profile) : defaultForm);
    setSuccess(null);
  }

  useEffect(() => {
    let active = true;
    void fetchProfiles().then((response) => {
      if (!active) return;
      setData(response);
      const firstCourseId = response.courses[0]?.id ?? "";
      const profile = response.profiles.find((item) => item.courseId === firstCourseId);
      setCourseId(firstCourseId);
      setForm(profile ? formFromProfile(profile) : defaultForm);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "学習プロファイルを取得できませんでした");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  function canAdvance(): boolean {
    if (step === 1) return courseId.length > 0;
    if (step === 2) return form.examDate.length > 0;
    return Number.isInteger(form.dailyStudyMinutes) && form.dailyStudyMinutes >= 5 && form.dailyStudyMinutes <= 720;
  }

  async function save(completeOnboarding: boolean) {
    if (!courseId || saving) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch("/api/study-profiles", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          courseId,
          learningMode: form.learningMode,
          examType: form.examType,
          learnerLevel: form.learnerLevel,
          examDate: form.examDate || null,
          dailyStudyMinutes: Number(form.dailyStudyMinutes),
          goal: form.goal,
          generationPreference: form.generationPreference,
          completeOnboarding,
        }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const parsed = z.object({ error: z.string(), details: z.array(z.string()).optional() }).safeParse(body);
        throw new Error(parsed.success ? [parsed.data.error, ...(parsed.data.details ?? [])].join("：") : "学習プロファイルを保存できませんでした");
      }
      const parsed = profileSchema.safeParse(body);
      if (!parsed.success) throw new Error("保存した学習プロファイルの形式が不正です");
      setData((current) => current ? {
        ...current,
        profiles: [...current.profiles.filter((profile) => profile.courseId !== parsed.data.courseId), parsed.data],
      } : current);
      setSuccess(completeOnboarding ? "学習プロファイルを設定しました。次はPDFを追加して、問題を確認しましょう。" : "学習プロファイルを保存しました。");
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "学習プロファイルを保存できませんでした");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <section className="panel flex items-center gap-3 p-6 text-sm text-[var(--muted)]"><LoaderCircle className="animate-spin" size={18} /> 学習プロファイルを読み込んでいます</section>;
  if (error && !data) return <section className="panel p-6 text-sm text-[var(--muted)]">{error}</section>;
  if (!data || data.courses.length === 0) {
    return <section className="panel p-6"><h2 className="text-xl font-semibold">先に教材を作成してください</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">学習プロファイルは教材ごとに保存します。PDFを追加すると教材を作成できます。</p><Link className="button-primary mt-5" href="/upload">PDFを追加 <ChevronRight size={16} /></Link></section>;
  }

  return (
    <section className="panel p-5 sm:p-7">
      {!settings && <div className="mb-7"><p className="eyebrow">Study setup</p><h2 className="mt-2 text-2xl font-semibold tracking-[-.04em]">試験に合わせて学習を整える</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">3つの質問だけで、後続の学習計画に必要な条件を保存します。目標や生成の好みはあとから変更できます。</p></div>}
      {!settings && <ol className="mb-7 grid gap-2 sm:grid-cols-3" aria-label="オンボーディングの進捗">{["教材", "試験", "学習時間"].map((label, index) => {
        const number = index + 1;
        const complete = step > number || (number === 3 && currentProfile?.onboardingCompletedAt !== null);
        return <li className="flex items-center gap-2 text-sm" key={label}>{complete ? <CheckCircle2 className="text-emerald-600" size={18} /> : <Circle className="text-[var(--faint)]" size={18} />}<span className={step === number ? "font-semibold" : "text-[var(--muted)]"}>{number}. {label}</span></li>;
      })}</ol>}

      <div className={settings ? "grid gap-5 sm:grid-cols-2" : "space-y-5"}>
        {(settings || step === 1) && <label className={settings ? "sm:col-span-2" : "block"}><span className="form-label">教材</span><select className="form-input mt-2" value={courseId} onChange={(event) => applyCourse(event.target.value)}>{data.courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}</select></label>}
        {(settings || step === 1) && <label><span className="form-label">学習モード</span><select className="form-input mt-2" value={form.learningMode} onChange={(event) => setForm((current) => ({ ...current, learningMode: event.target.value as FormValues["learningMode"] }))}><option value="medicine">医学</option><option value="general">一般</option><option value="language">語学</option><option value="law">法律</option><option value="history">歴史</option><option value="science">科学</option><option value="custom">カスタム</option></select></label>}
        {(settings || step === 2) && <><label><span className="form-label">試験の種類</span><select className="form-input mt-2" value={form.examType} onChange={(event) => setForm((current) => ({ ...current, examType: event.target.value as FormValues["examType"] }))}><option value="cbt">CBT</option><option value="japanese_national_exam">医師国家試験</option><option value="in_school_exam">学内試験</option><option value="usmle">USMLE</option><option value="general_medicine">一般医学</option><option value="custom">カスタム</option></select></label><label><span className="form-label">現在の習熟度</span><select className="form-input mt-2" value={form.learnerLevel} onChange={(event) => setForm((current) => ({ ...current, learnerLevel: event.target.value as FormValues["learnerLevel"] }))}><option value="beginner">初学者</option><option value="intermediate">中級者</option><option value="advanced">上級者</option></select></label><label><span className="form-label">試験日</span><input className="form-input mt-2" type="date" min={localDateKey()} value={form.examDate} onChange={(event) => setForm((current) => ({ ...current, examDate: event.target.value }))} required /></label></>}
        {(settings || step === 3) && <><label><span className="form-label">1日の学習時間（分）</span><input className="form-input mt-2" type="number" min={5} max={720} value={form.dailyStudyMinutes} onChange={(event) => setForm((current) => ({ ...current, dailyStudyMinutes: Number(event.target.value) }))} required /></label>{settings && <><label><span className="form-label">問題生成の好み</span><select className="form-input mt-2" value={form.generationPreference} onChange={(event) => setForm((current) => ({ ...current, generationPreference: event.target.value as FormValues["generationPreference"] }))}><option value="balanced">バランス</option><option value="exam_focused">試験重視</option><option value="understanding_focused">理解重視</option><option value="recall_focused">想起重視</option></select></label><label className="sm:col-span-2"><span className="form-label">学習目的（任意）</span><textarea className="form-input mt-2 min-h-24 resize-y" maxLength={2000} value={form.goal} onChange={(event) => setForm((current) => ({ ...current, goal: event.target.value }))} /></label></>}</>}
      </div>

      {error && <p className="mt-5 text-sm text-red-700" role="alert">{error}</p>}
      {success && <p className="mt-5 text-sm text-emerald-700" role="status">{success}</p>}
      <div className="mt-7 flex flex-wrap justify-between gap-3">
        {!settings && step > 1 ? <button className="button-secondary" type="button" onClick={() => setStep((current) => current - 1)}>戻る</button> : <span />}
        {settings ? <button className="button-primary" type="button" disabled={saving} onClick={() => void save(false)}>{saving ? <><LoaderCircle className="animate-spin" size={16} /> 保存中</> : "保存"}</button> : step < 3 ? <button className="button-primary" type="button" disabled={!canAdvance()} onClick={() => setStep((current) => current + 1)}>次へ <ChevronRight size={16} /></button> : <button className="button-primary" type="button" disabled={!canAdvance() || saving} onClick={() => void save(true)}>{saving ? <><LoaderCircle className="animate-spin" size={16} /> 保存中</> : "設定を完了"}</button>}
      </div>
    </section>
  );
}

function localDateKey(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function formFromProfile(profile: z.infer<typeof profileSchema>): FormValues {
  return {
    learningMode: profile.learningMode,
    examType: profile.examType,
    learnerLevel: profile.learnerLevel,
    examDate: profile.examDate ?? "",
    dailyStudyMinutes: profile.dailyStudyMinutes,
    goal: profile.goal,
    generationPreference: profile.generationPreference,
  };
}

async function fetchProfiles(): Promise<ProfileResponse> {
  const response = await fetch("/api/study-profiles");
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error("学習プロファイルを取得できませんでした");
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new Error("学習プロファイルの形式が不正です");
  return parsed.data;
}
