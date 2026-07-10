import { z } from "zod";

export const emailSchema = z
  .email("有効なメールアドレスを入力してください")
  .max(254, "メールアドレスが長すぎます");

export const passwordSchema = z
  .string()
  .min(8, "パスワードは8文字以上で入力してください")
  .max(72, "パスワードは72文字以内で入力してください");

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const signupSchema = loginSchema
  .extend({
    displayName: z
      .string()
      .trim()
      .min(1, "表示名を入力してください")
      .max(80, "表示名は80文字以内で入力してください"),
    confirmPassword: passwordSchema,
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "パスワードが一致しません",
    path: ["confirmPassword"],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type SignupInput = z.infer<typeof signupSchema>;
