import { MailCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Alert, EmptyState, Loading } from "@/components/ui/Feedback";
import { Field, focusFirstError, PasswordField } from "@/components/ui/Field";
import { asApiError } from "@/lib/api";
import { t } from "@/lib/i18n";
import { useSeo } from "@/lib/seo";
import { safePath } from "@/lib/storage";
import { authError, useAuth } from "@/state/auth";
import { toast } from "@/state/toast";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function Shell({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  useSeo({ title, noindex: true });
  return (
    <div className="mx-auto max-w-md space-y-5 sm:py-6">
      <div>
        <h1 className="text-2xl sm:text-3xl">{title}</h1>
        {intro && <p className="mt-1.5 text-muted">{intro}</p>}
      </div>
      {children}
    </div>
  );
}
type Errors = Record<string, string | undefined>;
function useForm(
  validate: (v: Record<string, string>) => Errors,
  action: (v: Record<string, string>) => Promise<void>,
) {
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const found = validate(v);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return focusFirstError(ref.current);
    setBusy(true);
    try {
      await action(v);
    } catch (x) {
      setErrors({ form: asApiError(x).message });
      focusFirstError(ref.current);
    } finally {
      setBusy(false);
    }
  };
  return { errors, busy, form: { ref, onSubmit, noValidate: true, className: "panel space-y-4 p-5 sm:p-7" } };
}
/** Second step for accounts that use an authenticator app. */
function MfaStep({ onDone }: { onDone: () => Promise<void> }) {
  const { ensureLoaded } = useAuth();
  const { errors, busy, form } = useForm(
    (v) => ({ code: /^\d{6}$/.test(v.code?.trim() ?? "") ? undefined : t("Enter the 6-digit code.") }),
    async (v) => {
      const s = await ensureLoaded();
      const { data } = await s.auth.mfa.listFactors();
      const factor = data?.totp[0];
      if (!factor) throw authError({ name: "", message: "", code: "mfa" } as never);
      const { error } = await s.auth.mfa.challengeAndVerify({ factorId: factor.id, code: v.code!.trim() });
      if (error) throw authError(error);
      await onDone();
    },
  );
  return (
    <Shell title={t("Enter your code")} intro={t("Open your authenticator app and enter the 6-digit code for ROVADO.")}>
      <form {...form}>
        <Field
          label={t("Code")}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          error={errors.code}
        />
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Button type="submit" busy={busy} className="w-full">
          {t("Continue")}
        </Button>
      </form>
    </Shell>
  );
}
const needsMfa = async (ensure: ReturnType<typeof useAuth>["ensureLoaded"]) => {
  const { data } = await (await ensure()).auth.mfa.getAuthenticatorAssuranceLevel();
  return data?.nextLevel === "aal2" && data.currentLevel !== "aal2";
};

export function Login() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safePath(params.get("next"));
  const [mfa, setMfa] = useState(false);
  const signingIn = useRef(false);
  const { errors, busy, form } = useForm(
    (v) => ({
      email: EMAIL.test(v.email?.trim() ?? "") ? undefined : t("Enter a valid email address."),
      password: v.password ? undefined : t("Enter your password."),
    }),
    async (v) => {
      signingIn.current = true;
      try {
        await auth.signIn(v.email!, v.password!);
        if (await needsMfa(auth.ensureLoaded)) return setMfa(true);
        navigate(next, { replace: true });
      } catch (e) {
        signingIn.current = false;
        throw e;
      }
    },
  );
  if (mfa)
    return (
      <MfaStep
        onDone={async () => {
          await auth.refreshAccess();
          navigate(next, { replace: true });
        }}
      />
    );
  if (auth.status === "user" && !signingIn.current && !params.has("mfa")) return <Navigate to={next} replace />;
  if (auth.status === "user" && params.has("mfa") && !signingIn.current)
    return (
      <MfaStep
        onDone={async () => {
          await auth.refreshAccess();
          navigate(next, { replace: true });
        }}
      />
    );
  return (
    <Shell title={t("Sign in")} intro={t("See your orders, addresses and saved products.")}>
      {params.get("confirmed") && <Alert tone="ok">{t("Your email is confirmed. You can sign in now.")}</Alert>}
      {params.get("expired") && (
        <Alert tone="warn">{t("Your session has expired. Sign in to carry on where you left off.")}</Alert>
      )}
      <form {...form}>
        <Field
          label={t("Email")}
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email}
        />
        <PasswordField label={t("Password")} name="password" autoComplete="current-password" error={errors.password} />
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Button type="submit" busy={busy} className="w-full">
          {t("Sign in")}
        </Button>
        <p className="text-sm">
          <Link className="link inline-flex min-h-11 items-center" to="/forgot-password">
            {t("Forgot your password?")}
          </Link>
        </p>
      </form>
      <p>
        {t("New here?")}{" "}
        <Link className="link" to={`/register?next=${encodeURIComponent(next)}`}>
          {t("Create an account")}
        </Link>
      </p>
    </Shell>
  );
}
export function Register() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safePath(params.get("next"));
  const [sent, setSent] = useState(false);
  const { errors, busy, form } = useForm(
    (v) => ({
      name: (v.name?.trim().length ?? 0) >= 2 ? undefined : t("Enter your name."),
      email: EMAIL.test(v.email?.trim() ?? "") ? undefined : t("Enter a valid email address."),
      password: (v.password?.length ?? 0) >= 8 ? undefined : t("Use at least 8 characters."),
    }),
    async (v) => {
      if ((await auth.signUp({ name: v.name!, email: v.email!, password: v.password! })) === "check_email")
        setSent(true);
      else navigate(next, { replace: true });
    },
  );
  if (auth.status === "user" && !busy) return <Navigate to={next} replace />;
  if (sent)
    return (
      <EmptyState
        level="h1"
        icon={MailCheck}
        title={t("Check your email")}
        action={<ButtonLink to="/login">{t("Go to sign in")}</ButtonLink>}
      >
        {t(
          "If that address can be used, a confirmation link is on its way. If you already have an account, sign in or reset your password instead.",
        )}
      </EmptyState>
    );
  return (
    <Shell title={t("Create an account")} intro={t("You can also check out without one.")}>
      <form {...form}>
        <Field label={t("Full name")} name="name" autoComplete="name" error={errors.name} />
        <Field
          label={t("Email")}
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email}
        />
        <PasswordField
          label={t("Password")}
          name="password"
          autoComplete="new-password"
          hint={t("At least 8 characters.")}
          error={errors.password}
        />
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Button type="submit" busy={busy} className="w-full">
          {t("Create account")}
        </Button>
        <p className="text-sm text-muted">
          {t("See how we use your details in the")}{" "}
          <Link className="link" to="/privacy">
            {t("privacy notice")}
          </Link>
          .
        </p>
      </form>
      <p>
        {t("Already have an account?")}{" "}
        <Link className="link" to={`/login?next=${encodeURIComponent(next)}`}>
          {t("Sign in")}
        </Link>
      </p>
    </Shell>
  );
}
export function ForgotPassword() {
  const auth = useAuth();
  const [sent, setSent] = useState(false);
  const { errors, busy, form } = useForm(
    (v) => ({ email: EMAIL.test(v.email?.trim() ?? "") ? undefined : t("Enter a valid email address.") }),
    async (v) => {
      const { error } = await (
        await auth.ensureLoaded()
      ).auth.resetPasswordForEmail(v.email!.trim(), { redirectTo: `${window.location.origin}/reset-password` });
      if (error) throw authError(error);
      setSent(true);
    },
  );
  if (sent)
    return (
      <EmptyState
        level="h1"
        icon={MailCheck}
        title={t("Check your email")}
        action={<ButtonLink to="/login">{t("Back to sign in")}</ButtonLink>}
      >
        {t(
          "If an account uses that address, you will receive a link to choose a new password. It can take a few minutes; look in spam too.",
        )}
      </EmptyState>
    );
  return (
    <Shell
      title={t("Reset your password")}
      intro={t("Enter your email and we will send you a link to choose a new one.")}
    >
      <form {...form}>
        <Field label={t("Email")} name="email" type="email" autoComplete="email" error={errors.email} />
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Button type="submit" busy={busy} className="w-full">
          {t("Send reset link")}
        </Button>
      </form>
    </Shell>
  );
}
export function ResetPassword() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "code" | "ready" | "invalid">("checking");
  const { ensureLoaded } = auth;
  useSeo({ title: t("Choose a new password"), noindex: true });
  useEffect(() => {
    ensureLoaded()
      .then(async (s) => {
        if (!(await s.auth.getSession()).data.session) return setState("invalid");
        setState((await needsMfa(ensureLoaded)) ? "code" : "ready"); // a link in an inbox does not replace the code
      })
      .catch(() => setState("invalid"));
  }, [ensureLoaded]);
  const { errors, busy, form } = useForm(
    (v) => ({
      password: (v.password?.length ?? 0) >= 8 ? undefined : t("Use at least 8 characters."),
      again: v.password === v.again ? undefined : t("The two passwords do not match."),
    }),
    async (v) => {
      const s = await ensureLoaded();
      const { error } = await s.auth.updateUser({ password: v.password! });
      if (error) throw authError(error);
      await s.auth.signOut({ scope: "others" }).catch(() => {}); // anyone using the old password is signed out
      toast(t("Your password was changed"));
      navigate("/account", { replace: true });
    },
  );
  if (state === "checking") return <Loading label={t("Checking your link")} />;
  if (state === "code") return <MfaStep onDone={async () => setState("ready")} />;
  if (state === "invalid")
    return (
      <EmptyState
        level="h1"
        icon={MailCheck}
        title={t("This link no longer works")}
        action={<ButtonLink to="/forgot-password">{t("Send a new link")}</ButtonLink>}
      >
        {t("Reset links can be used once and expire after a while.")}
      </EmptyState>
    );
  return (
    <Shell title={t("Choose a new password")}>
      <form {...form}>
        <PasswordField
          label={t("New password")}
          name="password"
          autoComplete="new-password"
          hint={t("At least 8 characters.")}
          error={errors.password}
        />
        <PasswordField label={t("New password again")} name="again" autoComplete="new-password" error={errors.again} />
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Button type="submit" busy={busy} className="w-full">
          {t("Save password")}
        </Button>
      </form>
    </Shell>
  );
}
/** Where links in account emails arrive. */
export function AuthCallback() {
  const { ensureLoaded } = useAuth();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  useSeo({ title: t("Signing you in"), noindex: true });
  useEffect(() => {
    const hash = window.location.hash,
      query = new URLSearchParams(window.location.search);
    if (/error=/.test(hash) || query.has("error")) return setFailed(true);
    ensureLoaded()
      .then((s) => s.auth.getSession())
      .then(
        ({ data }) =>
          navigate(
            /type=recovery/.test(hash) || query.get("type") === "recovery"
              ? "/reset-password"
              : data.session
                ? "/account"
                : "/login?confirmed=1",
            { replace: true },
          ),
        () => setFailed(true),
      );
  }, [ensureLoaded, navigate]);
  if (failed)
    return (
      <EmptyState
        level="h1"
        icon={MailCheck}
        title={t("This link no longer works")}
        action={<ButtonLink to="/login">{t("Go to sign in")}</ButtonLink>}
      >
        {t("It may have been used already or expired. Sign in, or ask for a new link.")}
      </EmptyState>
    );
  return <Loading label={t("Checking your link")} />;
}
