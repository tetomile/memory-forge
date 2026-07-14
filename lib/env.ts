import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z
    .url()
    .refine(
      (value) => {
        const url = new URL(value);
        return (
          url.protocol === "https:" ||
          ((url.protocol === "http:") &&
            (url.hostname === "127.0.0.1" || url.hostname === "localhost"))
        );
      },
      "Supabase URL must use HTTPS unless it targets local development.",
    ),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

function publicEnvInput(): Record<keyof PublicEnv, string | undefined> {
  return {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

export function parsePublicEnv(
  input: Record<keyof PublicEnv, string | undefined>,
) {
  return publicEnvSchema.safeParse(input);
}

export function getPublicEnv(): PublicEnv | null {
  const result = parsePublicEnv(publicEnvInput());
  return result.success ? result.data : null;
}

export function requirePublicEnv(): PublicEnv {
  const result = publicEnvSchema.safeParse(publicEnvInput());
  if (!result.success) {
    throw new Error(
      "Supabase public environment variables are missing or invalid. See .env.example.",
      { cause: result.error },
    );
  }
  return result.data;
}
