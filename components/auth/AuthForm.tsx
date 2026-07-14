"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, CheckCircle2, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { SetupNotice } from "@/components/ui/SetupNotice";
import {
  loginSchema,
  signupSchema,
  type LoginInput,
  type SignupInput,
} from "@/features/auth/schemas";
import { createClient } from "@/lib/supabase/client";

type AuthMode = "login" | "signup";

const subscribeToHydration = () => () => {};

function useHydrated(): boolean {
  return useSyncExternalStore(subscribeToHydration, () => true, () => false);
}

export function AuthForm({ mode }: { mode: AuthMode }) {
  return mode === "login" ? <LoginForm /> : <SignupForm />;
}

function LoginForm() {
  const searchParams = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);
  const hydrated = useHydrated();
  const supabase = createClient();
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  async function onSubmit(values: LoginInput) {
    setServerError(null);
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithPassword(values);
    if (error) {
      setServerError("ログインできませんでした。入力内容を確認してください。");
      return;
    }
    const { data: authenticated, error: authenticationError } =
      await supabase.auth.getUser();
    if (authenticationError || !authenticated.user) {
      setServerError("セッションを確認できませんでした。もう一度お試しください。");
      return;
    }
    const next = searchParams.get("next");
    window.location.assign(next?.startsWith("/") ? next : "/dashboard");
  }

  return (
    <>
      {!supabase && <SetupNotice />}
      <form className="mt-6 space-y-5" method="post" onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FormField
          label="メールアドレス"
          type="email"
          placeholder="you@example.com"
          autoComplete="email"
          error={form.formState.errors.email?.message}
          {...form.register("email")}
        />
        <FormField
          label="パスワード"
          type="password"
          placeholder="8文字以上"
          autoComplete="current-password"
          error={form.formState.errors.password?.message}
          {...form.register("password")}
        />
        <SubmitButton
          disabled={!supabase || !hydrated}
          submitting={form.formState.isSubmitting}
          label="ログイン"
        />
        {serverError && <ServerError message={serverError} />}
      </form>
      <AuthSwitch signup={false} />
    </>
  );
}

function SignupForm() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const hydrated = useHydrated();
  const supabase = createClient();
  const form = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      displayName: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });

  async function onSubmit(values: SignupInput) {
    setServerError(null);
    if (!supabase) return;
    const { error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        data: { display_name: values.displayName },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) {
      setServerError("アカウントを作成できませんでした。しばらくしてから再度お試しください。");
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <div className="py-8 text-center">
        <CheckCircle2 className="mx-auto text-[var(--accent)]" size={38} />
        <h2 className="mt-5 text-xl font-semibold">確認メールを送信しました</h2>
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
          メール内のリンクを開くと、学習スペースを利用できます。
        </p>
        <Link className="button-secondary mt-6 inline-flex" href="/login">
          ログインへ戻る
        </Link>
      </div>
    );
  }

  return (
    <>
      {!supabase && <SetupNotice />}
      <form className="mt-6 space-y-5" method="post" onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FormField
          label="表示名"
          type="text"
          placeholder="例：山田 学"
          autoComplete="name"
          error={form.formState.errors.displayName?.message}
          {...form.register("displayName")}
        />
        <FormField
          label="メールアドレス"
          type="email"
          placeholder="you@example.com"
          autoComplete="email"
          error={form.formState.errors.email?.message}
          {...form.register("email")}
        />
        <FormField
          label="パスワード"
          type="password"
          placeholder="8文字以上"
          autoComplete="new-password"
          error={form.formState.errors.password?.message}
          {...form.register("password")}
        />
        <FormField
          label="パスワード（確認）"
          type="password"
          placeholder="もう一度入力"
          autoComplete="new-password"
          error={form.formState.errors.confirmPassword?.message}
          {...form.register("confirmPassword")}
        />
        <SubmitButton
          disabled={!supabase || !hydrated}
          submitting={form.formState.isSubmitting}
          label="学習スペースを作る"
        />
        {serverError && <ServerError message={serverError} />}
      </form>
      <AuthSwitch signup />
    </>
  );
}

function SubmitButton({
  disabled,
  submitting,
  label,
}: {
  disabled: boolean;
  submitting: boolean;
  label: string;
}) {
  return (
    <button className="button-primary w-full" type="submit" disabled={disabled || submitting}>
      {submitting ? <LoaderCircle className="animate-spin" size={18} /> : <>{label}<ArrowRight size={17} /></>}
    </button>
  );
}

function ServerError({ message }: { message: string }) {
  return <p className="form-error rounded-xl bg-red-50 p-3" role="alert">{message}</p>;
}

function AuthSwitch({ signup }: { signup: boolean }) {
  return (
    <p className="mt-6 text-center text-sm text-[var(--muted)]">
      {signup ? "すでにアカウントをお持ちですか？" : "初めて利用しますか？"}{" "}
      <Link className="font-semibold text-[var(--ink)] underline-offset-4 hover:underline" href={signup ? "/login" : "/signup"}>
        {signup ? "ログイン" : "アカウント作成"}
      </Link>
    </p>
  );
}

function FormField({
  label,
  error,
  ...inputProps
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string | undefined;
}) {
  const id = inputProps.name || label;
  return (
    <label className="block" htmlFor={id}>
      <span className="form-label">{label}</span>
      <input
        className="form-input mt-2"
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        {...inputProps}
      />
      {error && (
        <span className="form-error mt-1.5 block" id={`${id}-error`} role="alert">
          {error}
        </span>
      )}
    </label>
  );
}
