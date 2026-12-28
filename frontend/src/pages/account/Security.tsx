import { useState, type FormEvent } from "react";
import { useReauth } from "@/components/Reauth";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Alert, Badge, PageHeading } from "@/components/ui/Feedback";
import { Field, PasswordField, TextareaField } from "@/components/ui/Field";
import { consent, setConsent } from "@/lib/analytics";
import { asApiError, rpc } from "@/lib/api";
import { formatDate, t } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import { checkPassword, getSupabase, unwrap } from "@/lib/supabase";
import { authError, useAuth } from "@/state/auth";
import { toast } from "@/state/toast";

const fail = (e: unknown) => {
  const x = asApiError(e);
  toast(x.message, { tone: "error" });
};
export function Security() {
  const { user, ensureLoaded, signOut, refreshAccess } = useAuth();
  const guard = useReauth();
  useSeo({ title: t("Sign-in and security"), noindex: true });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enrol, setEnrol] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const factors = useQuery(`mfa:${user!.id}`, async () => {
    const { data, error: e } = await (await ensureLoaded()).auth.mfa.listFactors();
    if (e) throw authError(e);
    return data.totp.map((f) => f.id);
  });
  const change = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const v = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setError(null);
    if (v.next!.length < 8) return setError(t("Use at least 8 characters for the new password."));
    if (v.next !== v.again) return setError(t("The two new passwords do not match."));
    setBusy(true);
    try {
      const s = await ensureLoaded();
      const wrong = factors.data?.length
        ? await checkPassword(user!.email!, v.current!)
        : (await s.auth.signInWithPassword({ email: user!.email!, password: v.current! })).error;
      if (wrong)
        return setError(
          wrong.code === "invalid_credentials" ? t("Your current password is not correct.") : authError(wrong).message,
        );
      await guard(async () => {
        const { error: x } = await s.auth.updateUser({ password: v.next });
        if (x) throw authError(x);
      });
      await s.auth.signOut({ scope: "others" });
      form.reset();
      toast(t("Password changed. Other devices have been signed out."));
    } catch (x) {
      setError(asApiError(x).message);
    } finally {
      setBusy(false);
    }
  };
  const start = async () => {
    try {
      const s = await ensureLoaded();
      const { data, error: e } = await s.auth.mfa.enroll({ factorType: "totp", friendlyName: `ROVADO ${Date.now()}` });
      if (e) throw authError(e);
      setEnrol({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    } catch (e) {
      fail(e);
    }
  };
  const verify = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code")).trim();
    try {
      const s = await ensureLoaded();
      const { error: x } = await s.auth.mfa.challengeAndVerify({ factorId: enrol!.id, code });
      if (x) throw authError(x);
      setEnrol(null);
      await factors.refetch();
      await refreshAccess();
      toast(t("Two-step verification is on"));
    } catch (x) {
      fail(x);
    }
  };
  const remove = async () => {
    try {
      const s = await ensureLoaded();
      await guard(async () => {
        const { error: x } = await s.auth.mfa.unenroll({ factorId: factors.data![0]! });
        if (x) throw authError(x);
      });
      await factors.refetch();
      await refreshAccess();
      toast(t("Two-step verification is off"));
    } catch (x) {
      fail(x);
    }
  };
  const on = Boolean(factors.data?.length);
  return (
    <>
      <PageHeading title={t("Sign-in and security")} />
      <form onSubmit={change} className="panel max-w-xl space-y-4 p-5">
        <h2 className="text-lg">{t("Change password")}</h2>
        <PasswordField label={t("Current password")} name="current" autoComplete="current-password" required />
        <PasswordField
          label={t("New password")}
          name="next"
          autoComplete="new-password"
          required
          hint={t("At least 8 characters.")}
        />
        <PasswordField label={t("New password again")} name="again" autoComplete="new-password" required />
        {error && <Alert tone="danger">{error}</Alert>}
        <Button type="submit" busy={busy}>
          {t("Change password")}
        </Button>
      </form>
      <section aria-labelledby="mfa" className="panel max-w-xl space-y-3 p-5">
        <h2 id="mfa" className="flex items-center gap-2 text-lg">
          {t("Two-step verification")}
          {factors.data && <Badge tone={on ? "ok" : "neutral"}>{on ? t("On") : t("Off")}</Badge>}
        </h2>
        <p className="text-muted">{t("Ask for a code from an authenticator app as well as your password.")}</p>
        {factors.error ? (
          <Alert tone="warn">{t("Two-step verification is not available at the moment.")}</Alert>
        ) : on ? (
          <Button variant="danger" onClick={() => setRemoving(true)}>
            {t("Turn off")}
          </Button>
        ) : enrol ? (
          <form onSubmit={verify} className="space-y-4">
            <img
              src={enrol.qr}
              alt={t("QR code for your authenticator app")}
              width={180}
              height={180}
              className="bg-white p-2"
            />
            <p className="text-sm">
              {t("Cannot scan it? Enter this key in the app:")}{" "}
              <code className="break-all rounded bg-sunken px-1.5 py-0.5">{enrol.secret}</code>
            </p>
            <Field
              label={t("6-digit code from the app")}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
            />
            <Button type="submit">{t("Turn on")}</Button>
          </form>
        ) : (
          factors.data && (
            <Button variant="secondary" onClick={() => void start()}>
              {t("Set up")}
            </Button>
          )
        )}
      </section>
      <section aria-labelledby="devices" className="panel max-w-xl space-y-3 p-5">
        <h2 id="devices" className="text-lg">
          {t("Signed-in devices")}
        </h2>
        <p className="text-muted">{t("Lost a phone or used a shared computer? Sign out everywhere except here.")}</p>
        <Button
          variant="secondary"
          onClick={() => signOut("others").then(() => toast(t("Other devices have been signed out")), fail)}
        >
          {t("Sign out other devices")}
        </Button>
      </section>
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={t("Turn off two-step verification?")}
        body={t("Your account will be protected by your password only.")}
        confirm={t("Turn off")}
        danger
        onConfirm={remove}
      />
    </>
  );
}
export function Privacy() {
  const { user } = useAuth();
  const guard = useReauth();
  const analytics = consent.use();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useSeo({ title: t("Privacy"), noindex: true });
  const request = useQuery<{ created_at: string } | null>(
    `deletion:${user!.id}`,
    async () =>
      (
        await unwrap(
          (await getSupabase())
            .from("account_requests")
            .select("created_at")
            .eq("user_id", user!.id)
            .eq("status", "open")
            .limit(1),
        )
      )[0] ?? null,
  );
  const download = async () => {
    setBusy(true);
    try {
      const data = await rpc("export_my_data");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      a.download = "rovado-my-data.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const erase = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get("note"));
    try {
      await guard(() => rpc("request_account_deletion", { p_note: note || null }));
      await request.refetch();
      setAsking(false);
      toast(t("Your request was received"));
    } catch (x) {
      fail(x);
    }
  };
  return (
    <>
      <PageHeading title={t("Privacy")} />
      <section aria-labelledby="counting" className="panel max-w-xl space-y-3 p-5">
        <h2 id="counting" className="text-lg">
          {t("Anonymous shopping steps")}
        </h2>
        <p className="text-muted">
          {analytics === "granted"
            ? t("You allow us to count steps such as product views, without your name or email.")
            : t("We are not counting your visits.")}
        </p>
        <Button variant="secondary" onClick={() => setConsent(analytics === "granted" ? "denied" : "granted")}>
          {analytics === "granted" ? t("Stop counting") : t("Allow counting")}
        </Button>
      </section>
      <section aria-labelledby="export" className="panel max-w-xl space-y-3 p-5">
        <h2 id="export" className="text-lg">
          {t("Your data")}
        </h2>
        <p className="text-muted">
          {t("Download your profile, addresses, orders, reviews and support messages as a file.")}
        </p>
        <Button variant="secondary" busy={busy} onClick={() => void download()}>
          {t("Download my data")}
        </Button>
      </section>
      <section aria-labelledby="erase" className="panel max-w-xl space-y-3 p-5">
        <h2 id="erase" className="text-lg">
          {t("Delete your account")}
        </h2>
        {request.data ? (
          <Alert tone="info">
            {t("You asked for your account to be deleted on {date}. A member of staff will handle it.", {
              date: formatDate(request.data.created_at),
            })}
          </Alert>
        ) : (
          <>
            <p className="text-muted">
              {t("Ask us to delete your account and personal details. We may need to keep some order records.")}
            </p>
            {asking ? (
              <form onSubmit={erase} className="space-y-4">
                <TextareaField label={t("Anything we should know?")} name="note" optional maxLength={1000} />
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => setAsking(false)}>
                    {t("Go back")}
                  </Button>
                  <Button type="submit" variant="danger">
                    {t("Request deletion")}
                  </Button>
                </div>
              </form>
            ) : (
              <Button variant="danger" onClick={() => setAsking(true)}>
                {t("Request deletion")}
              </Button>
            )}
          </>
        )}
      </section>
    </>
  );
}
