import { ChevronRight, LogOut, Package } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { ReauthProvider } from "@/components/Reauth";
import { OrderBadge, PaymentBadge } from "@/components/order/status";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Alert, EmptyState, ErrorState, Loading, PageHeading } from "@/components/ui/Feedback";
import { Field } from "@/components/ui/Field";
import { asApiError } from "@/lib/api";
import { formatDate, formatMoney, t } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import { getSupabase, unwrap } from "@/lib/supabase";
import { useAuth } from "@/state/auth";
import { toast } from "@/state/toast";

const LINKS = [
  ["/account", "Orders"],
  ["/account/profile", "Profile"],
  ["/account/addresses", "Addresses"],
  ["/account/security", "Sign-in and security"],
  ["/account/privacy", "Privacy"],
] as const;
export default function AccountLayout() {
  const { status, user, signOut } = useAuth();
  const { pathname } = useLocation();
  const wasSignedIn = useRef(false);
  if (status === "user") wasSignedIn.current = true;
  if (status === "loading") return <Loading label={t("Loading your account")} />;
  if (status === "guest")
    return <Navigate to={wasSignedIn.current ? "/" : `/login?next=${encodeURIComponent(pathname)}`} replace />;
  return (
    <ReauthProvider>
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label={t("Account")} className="panel p-2">
          <p className="truncate px-3 py-2 text-sm text-muted">{user?.email}</p>
          <ul className="scroll-row flex overflow-x-auto md:block">
            {LINKS.map(([to, label]) => (
              <li key={to}>
                <NavLink
                  end
                  to={to}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center whitespace-nowrap rounded-control px-3 text-sm font-semibold ${isActive ? "bg-brand-soft text-brand-strong" : "hover:bg-ink/10"}`
                  }
                >
                  {t(label)}
                </NavLink>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex min-h-11 w-full items-center gap-2 whitespace-nowrap rounded-control px-3 text-sm font-semibold hover:bg-ink/10"
              >
                <LogOut aria-hidden className="size-4" />
                {t("Sign out")}
              </button>
            </li>
          </ul>
        </nav>
        <div className="space-y-5">
          <Outlet />
        </div>
      </div>
    </ReauthProvider>
  );
}

interface OrderRow {
  id: number;
  public_ref: string;
  status: string;
  payment_status: string;
  total: number;
  currency: string;
  created_at: string;
  is_demo: boolean;
}
const PAGE = 10;
export function Orders() {
  const { user } = useAuth();
  const [shown, setShown] = useState(PAGE);
  useSeo({ title: t("Your orders"), noindex: true });
  const { data, error, refetch } = useQuery<OrderRow[]>(
    `orders:${user!.id}:${shown}`,
    async () =>
      unwrap(
        (await getSupabase())
          .from("orders")
          .select("id,public_ref,status,payment_status,total,currency,created_at,is_demo")
          .eq("user_id", user!.id)
          .order("created_at", { ascending: false })
          .limit(shown + 1),
      ),
    { keepPrevious: true },
  );
  return (
    <>
      <PageHeading title={t("Your orders")} />
      {error && !data ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : !data ? (
        <Loading />
      ) : !data.length ? (
        <EmptyState
          icon={Package}
          title={t("No orders yet")}
          action={<ButtonLink to="/search">{t("Browse products")}</ButtonLink>}
        >
          {t("Orders you place while signed in are listed here.")}
        </EmptyState>
      ) : (
        <>
          <ul className="panel divide-y divide-line">
            {data.slice(0, shown).map((o) => (
              <li key={o.id}>
                <Link to={`/order/${o.public_ref}`} className="flex items-center gap-4 p-4 hover:bg-sunken sm:p-5">
                  <span className="min-w-0 flex-1 space-y-1.5">
                    <span className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-semibold">{o.public_ref}</span>
                      <span className="text-sm text-muted">{formatDate(o.created_at)}</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      <OrderBadge status={o.status} />
                      {o.payment_status !== o.status && <PaymentBadge status={o.payment_status} />}
                    </span>
                  </span>
                  <span className="font-display font-bold tabular-nums">{formatMoney(o.total, o.currency)}</span>
                  <ChevronRight aria-hidden className="size-5 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
          {data.length > shown && (
            <Button variant="secondary" onClick={() => setShown(shown + PAGE)}>
              {t("Show more orders")}
            </Button>
          )}
        </>
      )}
    </>
  );
}

interface ProfileRow {
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
}
/** Shrinks a photo in the browser, which also removes any location data stored in it. */
async function squarePhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  canvas
    .getContext("2d")!
    .drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 256, 256);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("photo"))), "image/jpeg", 0.88));
}
export function Profile() {
  const { user } = useAuth();
  const id = user!.id;
  useSeo({ title: t("Profile"), noindex: true });
  const { data, error, refetch } = useQuery<ProfileRow>(`profile:${id}`, async () =>
    unwrap((await getSupabase()).from("profiles").select("full_name,phone,avatar_url").eq("id", id).single()),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (error && !data) return <ErrorState error={error} retry={() => void refetch()} />;
  if (!data) return <Loading />;
  const save = async (changes: Partial<ProfileRow>, done: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await unwrap((await getSupabase()).from("profiles").update(changes).eq("id", id));
      await refetch();
      toast(done);
    } catch (e) {
      setProblem(asApiError(e).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = new FormData(e.currentTarget);
    void save(
      {
        full_name: String(v.get("name")).trim().slice(0, 120),
        phone: String(v.get("phone")).trim().slice(0, 30) || null,
      },
      t("Profile saved"),
    );
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10_000_000)
      return setProblem(t("Choose a JPEG, PNG or WebP photo smaller than 10 MB."));
    setBusy(true);
    try {
      const s = await getSupabase();
      const path = `${id}/avatar-${Date.now()}.jpg`;
      const { error: e } = await s.storage
        .from("avatars")
        .upload(path, await squarePhoto(file), { contentType: "image/jpeg" });
      if (e) throw new Error();
      await save({ avatar_url: s.storage.from("avatars").getPublicUrl(path).data.publicUrl }, t("Photo saved"));
    } catch {
      setProblem(t("The photo could not be uploaded. Please try again."));
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeading title={t("Profile")} />
      {problem && <Alert tone="danger">{problem}</Alert>}
      <section aria-label={t("Photo")} className="panel flex flex-wrap items-center gap-5 p-5">
        {data.avatar_url ? (
          <img
            src={data.avatar_url}
            alt={t("Your photo")}
            width={72}
            height={72}
            className="size-[4.5rem] rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden
            className="grid size-[4.5rem] place-items-center rounded-full bg-sunken font-display text-2xl font-bold"
          >
            {(data.full_name || user!.email || "?")[0]!.toUpperCase()}
          </span>
        )}
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-control border border-control px-4 text-sm font-semibold focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-brand hover:bg-sunken">
            {t("Choose a photo")}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {data.avatar_url && (
            <Button variant="ghost" disabled={busy} onClick={() => void save({ avatar_url: null }, t("Photo removed"))}>
              {t("Remove")}
            </Button>
          )}
        </div>
      </section>
      <form onSubmit={submit} className="panel max-w-xl space-y-4 p-5">
        <Field
          label={t("Full name")}
          name="name"
          autoComplete="name"
          required
          maxLength={120}
          defaultValue={data.full_name ?? ""}
        />
        <Field
          label={t("Phone")}
          name="phone"
          type="tel"
          optional
          autoComplete="tel"
          maxLength={30}
          defaultValue={data.phone ?? ""}
        />
        <Field
          label={t("Email")}
          name="email"
          value={user!.email ?? ""}
          disabled
          readOnly
          hint={t("Contact support to change your email address.")}
        />
        <Button type="submit" busy={busy}>
          {t("Save profile")}
        </Button>
      </form>
    </>
  );
}
export function OldOrderRedirect() {
  // Older links used the internal order number, which only its owner can look up.
  const { pathname } = useLocation();
  const id = pathname.split("/").pop();
  const { status } = useAuth();
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => {
    if (status === "guest") setTo(`/login?next=${encodeURIComponent(pathname)}`);
    if (status === "user")
      void getSupabase()
        .then((s) => s.from("orders").select("public_ref").eq("id", id!).maybeSingle())
        .then(({ data }) => setTo(data ? `/order/${data.public_ref}` : "/account"));
  }, [status, id, pathname]);
  return to ? <Navigate to={to} replace /> : <Loading />;
}
