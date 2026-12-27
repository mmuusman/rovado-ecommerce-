import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Stars } from "@/components/ui/Controls";
import { Alert, Badge } from "@/components/ui/Feedback";
import { Field, TextareaField } from "@/components/ui/Field";
import { asApiError } from "@/lib/api";
import { formatDate, t, tn } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { getSupabase, unwrap } from "@/lib/supabase";
import type { Product } from "@/lib/types";
import { useAuth } from "@/state/auth";
import { toast } from "@/state/toast";

interface Mine {
  id: number;
  rating: number;
  title: string | null;
  comment: string;
  status: string;
}

function ReviewForm({ product, userId, onChange }: { product: Product; userId: string; onChange: () => void }) {
  const key = `my-review:${userId}:${product.id}`;
  const {
    data: mine,
    loading,
    refetch,
  } = useQuery<Mine | null>(
    key,
    async () =>
      (
        await unwrap(
          (await getSupabase())
            .from("reviews")
            .select("id,rating,title,comment,status")
            .eq("product_id", product.id)
            .eq("user_id", userId)
            .limit(1),
        )
      )[0] ?? null,
  );
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (loading) return null;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = new FormData(e.currentTarget);
    const rating = Number(v.get("rating")),
      comment = String(v.get("comment")).trim(),
      title = String(v.get("title")).trim() || null;
    if (!rating) return setError(t("Choose a rating from 1 to 5 stars."));
    if (comment.length < 10) return setError(t("Write at least 10 characters about the product."));
    setBusy(true);
    setError(null);
    try {
      const s = await getSupabase();
      await unwrap(
        mine
          ? s.from("reviews").update({ rating, comment, title }).eq("id", mine.id)
          : s.from("reviews").insert({ product_id: product.id, user_id: userId, rating, comment, title }),
      );
      setEditing(false);
      await refetch();
      onChange();
      toast(t("Thank you. Your review will appear once it has been checked."));
    } catch (err) {
      setError(asApiError(err).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await unwrap((await getSupabase()).from("reviews").delete().eq("id", mine!.id));
      await refetch();
      onChange();
      toast(t("Your review was deleted"));
    } catch (err) {
      toast(asApiError(err).message, { tone: "error" });
    }
  };
  if (mine && !editing)
    return (
      <div className="space-y-3 rounded-control bg-sunken p-4 text-sm">
        <p className="font-semibold">
          {t("Your review")}{" "}
          {mine.status !== "approved" && (
            <Badge tone="warn">{mine.status === "pending" ? t("Waiting for approval") : t("Not published")}</Badge>
          )}
        </p>
        <Stars value={mine.rating} />
        <p>{mine.comment}</p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            {t("Edit")}
          </Button>
          <Button variant="danger" onClick={() => void remove()}>
            {t("Delete")}
          </Button>
        </div>
      </div>
    );
  return (
    <form noValidate onSubmit={submit} className="space-y-4 rounded-control bg-sunken p-4">
      <fieldset>
        <legend className="mb-1 text-sm font-semibold">{t("Your rating")}</legend>
        <div className="flex flex-wrap gap-x-4">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="radio"
                name="rating"
                value={n}
                defaultChecked={mine?.rating === n}
                className="size-5 accent-[rgb(var(--brand))]"
              />
              {tn(n, "{n} star", "{n} stars")}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label={t("Headline")} name="title" optional maxLength={120} defaultValue={mine?.title ?? ""} />
      <TextareaField
        label={t("What should other shoppers know?")}
        name="comment"
        maxLength={2000}
        defaultValue={mine?.comment ?? ""}
        hint={t("Your first name is shown with your review.")}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" busy={busy}>
        {mine ? t("Update review") : t("Send review")}
      </Button>
    </form>
  );
}
export function Reviews({ product, onChange }: { product: Product; onChange: () => void }) {
  const { status, user } = useAuth();
  const { pathname } = useLocation();
  return (
    <section id="reviews" aria-labelledby="reviews-h" className="panel space-y-5 p-5 sm:p-7">
      <div className="flex flex-wrap items-center gap-4">
        <h2 id="reviews-h" className="text-xl">
          {t("Customer reviews")}
        </h2>
        {product.rating && <Stars value={product.rating.average} count={product.rating.count} />}
      </div>
      {product.reviews.length === 0 && <p className="text-muted">{t("No reviews yet.")}</p>}
      <ul className="divide-y divide-line">
        {product.reviews.map((r) => (
          <li key={r.id} className="space-y-1.5 py-4 first:pt-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Stars value={r.rating} />
              {r.title && <span className="font-semibold">{r.title}</span>}
            </div>
            <p className="max-w-prose whitespace-pre-line">{r.comment}</p>
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <span>
                {r.name},{" "}
                <time dateTime={r.at} suppressHydrationWarning>
                  {formatDate(r.at)}
                </time>
              </span>
              {r.verified && <Badge tone="ok">{t("Bought here")}</Badge>}
            </p>
          </li>
        ))}
      </ul>
      {status === "user" && user ? (
        <ReviewForm product={product} userId={user.id} onChange={onChange} />
      ) : (
        status === "guest" && (
          <p className="text-sm">
            <Link className="link" to={`/login?next=${encodeURIComponent(pathname)}`}>
              {t("Sign in")}
            </Link>{" "}
            {t("to write a review.")}
          </p>
        )
      )}
    </section>
  );
}
