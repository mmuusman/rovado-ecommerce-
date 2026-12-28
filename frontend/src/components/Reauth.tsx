import { createContext, useCallback, useContext, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/Feedback";
import { Field, PasswordField } from "@/components/ui/Field";
import { ApiError, asApiError } from "@/lib/api";
import { t } from "@/lib/i18n";
import { authError, useAuth } from "@/state/auth";

type Guarded = <T>(action: () => Promise<T>) => Promise<T>;
const Context = createContext<Guarded | null>(null);
/** Runs an action; if the server wants a recent sign-in first, asks for the password (or code) and tries again. */
export const useReauth = () => useContext(Context)!;
export function ReauthProvider({ children }: { children: ReactNode }) {
  const { user, ensureLoaded } = useAuth();
  const [mode, setMode] = useState<"password" | "code" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = useRef<{ resolve: () => void; reject: (e: Error) => void } | null>(null);
  const run: Guarded = useCallback(
    async (action) => {
      try {
        return await action();
      } catch (e) {
        if (!["REAUTH_REQUIRED", "INSUFFICIENT_AAL"].includes(asApiError(e).code)) throw e;
        const { data } = await (await ensureLoaded()).auth.mfa.listFactors();
        setError(null);
        setMode(data?.totp.length ? "code" : "password");
        await new Promise<void>((resolve, reject) => {
          waiting.current = { resolve, reject };
        });
        return action();
      }
    },
    [ensureLoaded],
  );
  const close = () => {
    setMode(null);
    waiting.current?.reject(new ApiError(t("Cancelled. Nothing was changed."), "CANCELLED"));
    waiting.current = null;
  };
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const secret = String(new FormData(e.currentTarget).get("secret")).trim();
    setBusy(true);
    setError(null);
    try {
      const s = await ensureLoaded();
      if (mode === "password") {
        const r = await s.auth.signInWithPassword({ email: user!.email!, password: secret });
        if (r.error) throw authError(r.error);
      } else {
        const f = (await s.auth.mfa.listFactors()).data!.totp[0]!;
        const r = await s.auth.mfa.challengeAndVerify({ factorId: f.id, code: secret });
        if (r.error) throw authError(r.error);
      }
      const w = waiting.current;
      waiting.current = null;
      setMode(null);
      w?.resolve();
    } catch (x) {
      const err = asApiError(x);
      setError(err.code === "INVALID_CREDENTIALS" ? t("That password is not correct.") : err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Context.Provider value={run}>
      {children}
      <Dialog
        open={mode !== null}
        onClose={() => {
          if (waiting.current) close();
        }}
        title={t("Confirm it is you")}
        size="sm"
      >
        <form onSubmit={submit} className="space-y-4">
          <p className="text-muted">{t("This change is sensitive, so we check again.")}</p>
          {mode === "code" ? (
            <Field
              label={t("Code from your authenticator app")}
              name="secret"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              autoFocus
            />
          ) : (
            <PasswordField label={t("Password")} name="secret" autoComplete="current-password" required autoFocus />
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <Button type="submit" busy={busy} className="w-full">
            {t("Confirm")}
          </Button>
        </form>
      </Dialog>
    </Context.Provider>
  );
}
