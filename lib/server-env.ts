import { z } from "zod";

const serverEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  OPENAI_API_KEY: z.string().min(20).optional(),
  OPENAI_MODEL: z.string().min(1).max(100).optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function requireServerEnv(): ServerEnv {
  const result = serverEnvSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY:
      process.env.SUPABASE_SERVICE_ROLE_KEY || undefined,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY || undefined,
    OPENAI_MODEL: process.env.OPENAI_MODEL || undefined,
  });

  if (!result.success) {
    throw new Error(
      "Server environment variables are missing or invalid. See .env.example.",
      { cause: result.error },
    );
  }
  return result.data;
}

export function requireOpenAIEnv(): { apiKey: string; model: string } {
  const env = requireServerEnv();
  if (!env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEYが未設定です。.env.exampleを確認してください");
  }
  return {
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL ?? "gpt-5.4-mini",
  };
}
