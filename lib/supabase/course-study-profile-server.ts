import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CourseStudyProfile, CourseStudyProfileInput } from "@/features/course-profile/schema";
import {
  generationPreferenceSchema,
  learnerLevelSchema,
  learningModeSchema,
  medicalExamTypeSchema,
} from "@/features/course-profile/schema";

const profileRowSchema = z.object({
  id: z.uuid(),
  course_id: z.uuid(),
  user_id: z.uuid(),
  profile_version: z.number().int().positive(),
  learning_mode: learningModeSchema,
  exam_type: medicalExamTypeSchema,
  learner_level: learnerLevelSchema,
  exam_date: z.iso.date().nullable(),
  daily_study_minutes: z.number().int().min(5).max(720),
  goal: z.string(),
  generation_preference: generationPreferenceSchema,
  onboarding_completed_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

const courseRowSchema = z.object({ id: z.uuid(), title: z.string().min(1).max(200) });
const timezoneRowSchema = z.object({ timezone: z.string().min(1).max(80) });

export type ProfileCourse = z.infer<typeof courseRowSchema>;

export class SupabaseCourseStudyProfileRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async list(): Promise<{ courses: ProfileCourse[]; profiles: CourseStudyProfile[] }> {
    const [coursesResult, profilesResult] = await Promise.all([
      this.supabase.from("courses").select("id, title").neq("status", "deleted").order("title"),
      this.supabase.from("course_study_profiles").select("*"),
    ]);
    if (coursesResult.error) throw new Error(`教材を取得できませんでした: ${coursesResult.error.message}`);
    if (profilesResult.error) throw new Error(`学習プロファイルを取得できませんでした: ${profilesResult.error.message}`);
    const courses = z.array(courseRowSchema).safeParse(coursesResult.data as unknown);
    const profiles = z.array(profileRowSchema).safeParse(profilesResult.data as unknown);
    if (!courses.success || !profiles.success) throw new Error("学習プロファイルの形式が不正です");
    return { courses: courses.data, profiles: profiles.data.map(mapProfile) };
  }

  async getTimezone(): Promise<string> {
    const { data, error } = await this.supabase.from("profiles").select("timezone").maybeSingle();
    if (error) throw new Error(`タイムゾーンを取得できませんでした: ${error.message}`);
    const parsed = timezoneRowSchema.safeParse(data as unknown);
    return parsed.success ? parsed.data.timezone : "Asia/Tokyo";
  }

  async save(input: CourseStudyProfileInput, userId: string): Promise<CourseStudyProfile> {
    const existing = await this.findByCourseId(input.courseId);
    const onboardingCompletedAt = existing?.onboardingCompletedAt
      ?? (input.completeOnboarding ? new Date().toISOString() : null);
    const { data, error } = await this.supabase
      .from("course_study_profiles")
      .upsert({
        course_id: input.courseId,
        user_id: userId,
        learning_mode: input.learningMode,
        exam_type: input.examType,
        learner_level: input.learnerLevel,
        exam_date: input.examDate,
        daily_study_minutes: input.dailyStudyMinutes,
        goal: input.goal,
        generation_preference: input.generationPreference,
        onboarding_completed_at: onboardingCompletedAt,
      }, { onConflict: "course_id" })
      .select("*")
      .single();
    if (error) throw new Error(`学習プロファイルを保存できませんでした: ${error.message}`);
    const parsed = profileRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("保存した学習プロファイルの形式が不正です");
    return mapProfile(parsed.data);
  }

  private async findByCourseId(courseId: string): Promise<CourseStudyProfile | null> {
    const { data, error } = await this.supabase
      .from("course_study_profiles")
      .select("*")
      .eq("course_id", courseId)
      .maybeSingle();
    if (error) throw new Error(`学習プロファイルを取得できませんでした: ${error.message}`);
    if (!data) return null;
    const parsed = profileRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("学習プロファイルの形式が不正です");
    return mapProfile(parsed.data);
  }
}

function mapProfile(row: z.infer<typeof profileRowSchema>): CourseStudyProfile {
  return {
    id: row.id,
    courseId: row.course_id,
    userId: row.user_id,
    profileVersion: row.profile_version,
    learningMode: row.learning_mode,
    examType: row.exam_type,
    learnerLevel: row.learner_level,
    examDate: row.exam_date,
    dailyStudyMinutes: row.daily_study_minutes,
    goal: row.goal,
    generationPreference: row.generation_preference,
    onboardingCompletedAt: row.onboarding_completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
