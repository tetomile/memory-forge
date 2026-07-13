import { z } from "zod";

export const learningModeSchema = z.enum([
  "general",
  "medicine",
  "language",
  "law",
  "history",
  "science",
  "custom",
]);

export const medicalExamTypeSchema = z.enum([
  "cbt",
  "japanese_national_exam",
  "in_school_exam",
  "usmle",
  "general_medicine",
  "custom",
]);

export const learnerLevelSchema = z.enum(["beginner", "intermediate", "advanced"]);

export const generationPreferenceSchema = z.enum([
  "balanced",
  "exam_focused",
  "understanding_focused",
  "recall_focused",
]);

const baseCourseStudyProfileInputSchema = z.object({
  courseId: z.uuid(),
  learningMode: learningModeSchema,
  examType: medicalExamTypeSchema,
  learnerLevel: learnerLevelSchema,
  examDate: z.iso.date().nullable(),
  dailyStudyMinutes: z.number().int().min(5).max(720),
  goal: z.string().trim().max(2_000).default(""),
  generationPreference: generationPreferenceSchema.default("balanced"),
  completeOnboarding: z.boolean().default(false),
});

export type CourseStudyProfileInput = z.infer<typeof baseCourseStudyProfileInputSchema>;
export type LearningMode = z.infer<typeof learningModeSchema>;
export type MedicalExamType = z.infer<typeof medicalExamTypeSchema>;
export type LearnerLevel = z.infer<typeof learnerLevelSchema>;
export type GenerationPreference = z.infer<typeof generationPreferenceSchema>;

export type CourseStudyProfile = Omit<CourseStudyProfileInput, "completeOnboarding"> & {
  id: string;
  userId: string;
  profileVersion: number;
  onboardingCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DailyPrescriptionProfile = Pick<
  CourseStudyProfile,
  "courseId" | "dailyStudyMinutes" | "examDate" | "examType" | "learnerLevel" | "learningMode"
>;

export function createCourseStudyProfileInputSchema(today = utcDateKey(new Date())) {
  return baseCourseStudyProfileInputSchema.superRefine((value, context) => {
    if (value.examDate !== null && value.examDate < today) {
      context.addIssue({
        code: "custom",
        path: ["examDate"],
        message: "試験日は今日以降の日付を指定してください",
      });
    }
    if (value.completeOnboarding && value.examDate === null) {
      context.addIssue({
        code: "custom",
        path: ["examDate"],
        message: "オンボーディングを完了するには試験日を指定してください",
      });
    }
  });
}

export const courseStudyProfileInputSchema = createCourseStudyProfileInputSchema();

export function isOnboardingComplete(profile: Pick<CourseStudyProfile, "examDate" | "onboardingCompletedAt">): boolean {
  return profile.examDate !== null && profile.onboardingCompletedAt !== null;
}

// P6-04 consumes this compact, content-free input. It deliberately does not
// alter FSRS state or queue ordering; those responsibilities remain in P6-04.
export function toDailyPrescriptionProfile(profile: CourseStudyProfile): DailyPrescriptionProfile {
  return {
    courseId: profile.courseId,
    dailyStudyMinutes: profile.dailyStudyMinutes,
    examDate: profile.examDate,
    examType: profile.examType,
    learnerLevel: profile.learnerLevel,
    learningMode: profile.learningMode,
  };
}

function utcDateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}
