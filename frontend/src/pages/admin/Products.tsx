import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ProductImage } from "@/components/product/ProductImage";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Table } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Alert, Badge, Breadcrumbs, PageHeading } from "@/components/ui/Feedback";
import { Checkbox, Field, SelectField, TextareaField } from "@/components/ui/Field";
import { ApiError, asApiError, rpc } from "@/lib/api";
import { formatDateTime, formatMoney, t, tn } from "@/lib/i18n";
import { invalidate, useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import { getSupabase, unwrap } from "@/lib/supabase";
import { useAuth } from "@/state/auth";
import { isImageUrl, likeTerm, numberOr, orNull, PAGE, Pager, Result, useAct, useList } from "./kit";

interface Row {
  id: number;
  title: string;
  sku: string | null;
  brand: string | null;
  image: string | null;
  price: number;
  stock_quantity: number;
  status: string;
  category_id: number | null;
}
const STATUS: Record<string, [string, "ok" | "neutral" | "warn"]> = {
  published: ["Published", "ok"],
  draft: ["Draft", "warn"],
  archived: ["Archived", "neutral"],
};
const refresh = () => {
  for (const p of [
    "admin:products",
    "admin:product:",
    "product:",
    "catalog:",
    "collection:",
    "storefront",
    "admin:metrics",
  ])
    invalidate(p);
};
export function AdminProducts() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "",
    status = params.get("status") ?? "",
    page = Math.max(1, Number(params.get("page")) || 1);
  const { busy, run } = useAct();
  const [picked, setPicked] = useState<number[]>([]);
  const [bulk, setBulk] = useState<string | null>(null);
  useSeo({ title: t("Products"), noindex: true });
  const list = useList<Row>(`products:${q}:${status}:${page}`, (s) => {
    let b = s
      .from("products")
      .select("id,title,sku,brand,image,price,stock_quantity,status,category_id", { count: "exact" });
    if (status) b = b.eq("status", status);
    if (likeTerm(q)) b = b.or(`title.ilike.*${likeTerm(q)}*,sku.ilike.*${likeTerm(q)}*,brand.ilike.*${likeTerm(q)}*`);
    return b.order("updated_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  });
  const go = (patch: Record<string, string>) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries({ page: "", ...patch }))
      if (v) n.set(k, v);
      else n.delete(k);
    setPicked([]);
    setParams(n);
  };
  const apply = async () => {
    await run(async () => {
      await unwrap((await getSupabase()).from("products").update({ status: bulk }).in("id", picked));
      refresh();
      setPicked([]);
    }, t("Products updated"));
  };
  return (
    <>
      <PageHeading
        title={t("Products")}
        actions={<ButtonLink to="/admin/products/new">{t("Add product")}</ButtonLink>}
      />
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go({ q: String(new FormData(e.currentTarget).get("q")) });
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <Field
          className="min-w-60 flex-1"
          label={t("Name, brand or product code")}
          name="q"
          type="search"
          key={q}
          defaultValue={q}
        />
        <SelectField label={t("Status")} value={status} onChange={(e) => go({ status: e.target.value })}>
          <option value="">{t("All")}</option>
          {Object.entries(STATUS).map(([k, [l]]) => (
            <option key={k} value={k}>
              {t(l)}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="secondary">
          {t("Search")}
        </Button>
      </form>
      {picked.length > 0 && (
        <div className="panel flex flex-wrap items-center gap-3 p-3 text-sm">
          <strong>{tn(picked.length, "{n} selected", "{n} selected")}</strong>
          <Button variant="secondary" disabled={busy} onClick={() => setBulk("published")}>
            {t("Publish")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => setBulk("draft")}>
            {t("Move to draft")}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => setBulk("archived")}>
            {t("Archive")}
          </Button>
        </div>
      )}
      <Result q={list}>
        {({ items, total }) => (
          <>
            <Table
              caption={t("Products")}
              head={[
                <span key="s" className="sr-only">
                  {t("Select")}
                </span>,
                t("Product"),
                t("Product code"),
                t("Price"),
                t("Stock"),
                t("Status"),
              ]}
            >
              {items.map((p) => (
                <tr key={p.id}>
                  <td>
                    <input
                      type="checkbox"
                      className="size-5 accent-[rgb(var(--brand))]"
                      aria-label={t("Select {name}", { name: p.title })}
                      checked={picked.includes(p.id)}
                      onChange={(e) =>
                        setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))
                      }
                    />
                  </td>
                  <td>
                    <Link
                      to={`/admin/products/${p.id}`}
                      className="flex items-center gap-3 font-semibold hover:underline"
                    >
                      <ProductImage src={p.image} alt="" size={44} className="size-11 rounded" />
                      {p.title}
                    </Link>
                  </td>
                  <td>{p.sku ?? "–"}</td>
                  <td className="tabular-nums">{formatMoney(p.price)}</td>
                  <td className={`tabular-nums ${p.stock_quantity <= 5 ? "font-bold text-danger" : ""}`}>
                    {p.stock_quantity}
                  </td>
                  <td>
                    <Badge tone={STATUS[p.status]?.[1]}>{t(STATUS[p.status]?.[0] ?? p.status)}</Badge>
                  </td>
                </tr>
              ))}
              {!items.length && (
                <tr>
                  <td colSpan={6} className="text-center text-muted">
                    {t("No products match.")}
                  </td>
                </tr>
              )}
            </Table>
            <Pager page={page} total={total} onPage={(p) => go({ page: String(p) })} />
          </>
        )}
      </Result>
      <ConfirmDialog
        open={bulk !== null}
        onClose={() => setBulk(null)}
        title={t("Update {n} products?", { n: picked.length })}
        body={
          bulk === "published"
            ? t("They will be visible in the store.")
            : t("They will no longer be visible in the store. Past orders are not affected.")
        }
        confirm={t("Update")}
        onConfirm={apply}
      />
    </>
  );
}

type Full = Record<string, unknown> & {
  id: number;
  title: string;
  status: string;
  stock_quantity: number;
  image: string | null;
  slug: string;
};
interface Movement {
  id: number;
  delta: number;
  quantity_after: number;
  reason: string;
  note: string | null;
  created_at: string;
}
const SPECS: [string, string][] = [
  ["processor", "Processor"],
  ["ram", "Memory"],
  ["storage", "Storage"],
  ["display", "Display"],
  ["gpu", "Graphics"],
  ["camera", "Camera"],
  ["operating_system", "Operating system"],
];
export function ProductEditor() {
  const { id = "new" } = useParams();
  const isNew = id === "new";
  const navigate = useNavigate();
  const { can } = useAuth();
  const { busy, run } = useAct();
  const [error, setError] = useState<string | null>(null);
  const [adjust, setAdjust] = useState(false);
  const q = useQuery<Full>(isNew ? null : `admin:product:${id}`, async () =>
    unwrap((await getSupabase()).from("products").select("*").eq("id", id).single()),
  );
  const cats = useQuery<{ id: number; name: string }[]>("admin:categories", async () =>
    unwrap((await getSupabase()).from("categories").select("id,name").order("sort_order")),
  );
  const moves = useQuery<Movement[]>(isNew || !can("inventory.write") ? null : `admin:product:${id}:moves`, async () =>
    unwrap(
      (await getSupabase())
        .from("inventory_movements")
        .select("id,delta,quantity_after,reason,note,created_at")
        .eq("product_id", id)
        .order("id", { ascending: false })
        .limit(15),
    ),
  );
  useSeo({ title: isNew ? t("New product") : (q.data?.title ?? t("Product")), noindex: true });
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setError(null);
    try {
      const price = numberOr(v.price, t("Enter a price of 0 or more."))!;
      const old = numberOr(v.old_price, t("Enter a valid previous price."), { optional: true });
      if (v.compare_at_verified && (old === null || old <= price))
        throw new ApiError(t("A previous price must be higher than the current price."), "INVALID");
      const images = v
        .images!.split(/\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      const bad = [v.image!, ...images].filter(Boolean).find((u) => !isImageUrl(u));
      if (bad)
        throw new ApiError(
          t("Photo addresses must start with https:// or be a path on this site: {u}", { u: bad.slice(0, 80) }),
          "INVALID",
        );
      if (v.status === "published" && (!v.image?.trim() || !v.short_description?.trim()))
        throw new ApiError(t("Add a main photo and a short description before publishing."), "INVALID");
      const row = {
        title: v.title!.trim(),
        name: v.title!.trim(),
        brand: orNull(v.brand),
        sku: orNull(v.sku),
        category_id: Number(v.category_id),
        price,
        old_price: old,
        compare_at_verified: Boolean(v.compare_at_verified),
        short_description: orNull(v.short_description),
        description: orNull(v.description),
        image: orNull(v.image),
        images,
        additional_images: [],
        status: v.status,
        is_featured: Boolean(v.is_featured),
        is_new: Boolean(v.is_new),
        is_popular: Boolean(v.is_popular),
        ...Object.fromEntries(SPECS.map(([k]) => [k, orNull(v[k])])),
        ...(isNew && {
          stock_quantity: numberOr(v.stock_quantity, t("Enter the starting stock as a whole number."), {
            integer: true,
          }),
          stock: "in",
        }),
      };
      const ok = await run(async () => {
        const s = await getSupabase();
        const saved = await unwrap(
          isNew
            ? s.from("products").insert(row).select("id").single()
            : s.from("products").update(row).eq("id", id).select("id").single(),
        );
        refresh();
        if (isNew) navigate(`/admin/products/${saved.id}`, { replace: true });
      }, t("Product saved"));
      if (!ok) setError(t("The product was not saved. Check that the product code is not already in use."));
    } catch (x) {
      setError(asApiError(x).message);
    }
  };
  const form = (p: Partial<Full>) => {
    const val = (k: string) => (p[k] ?? "") as string;
    return (
      <form key={String(p.updated_at ?? "new")} onSubmit={submit} className="space-y-5">
        {error && <Alert tone="danger">{error}</Alert>}
        <section aria-label={t("Basics")} className="panel grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
          <Field
            className="sm:col-span-2"
            label={t("Name")}
            name="title"
            required
            minLength={3}
            maxLength={200}
            defaultValue={val("title")}
          />
          <Field label={t("Brand")} name="brand" required defaultValue={val("brand")} />
          <Field label={t("Product code")} name="sku" required maxLength={64} defaultValue={val("sku")} />
          <SelectField
            label={t("Category")}
            name="category_id"
            required
            key={cats.data?.length}
            defaultValue={val("category_id")}
          >
            {cats.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={t("Status")}
            name="status"
            defaultValue={val("status") || "draft"}
            hint={t("Only published products appear in the store.")}
          >
            {Object.entries(STATUS).map(([k, [l]]) => (
              <option key={k} value={k}>
                {t(l)}
              </option>
            ))}
          </SelectField>
        </section>
        <section aria-label={t("Price and stock")} className="panel grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
          <Field
            label={t("Price")}
            name="price"
            type="number"
            step="0.01"
            min="0"
            required
            defaultValue={val("price")}
          />
          {isNew ? (
            <Field
              label={t("Starting stock")}
              name="stock_quantity"
              type="number"
              min="0"
              step="1"
              required
              defaultValue="0"
            />
          ) : (
            <div>
              <p className="mb-1.5 text-sm font-semibold">{t("Stock")}</p>
              <p className="flex min-h-11 items-center gap-4">
                <strong className="text-lg">{p.stock_quantity}</strong>
                {can("inventory.write") && (
                  <Button variant="secondary" onClick={() => setAdjust(true)}>
                    {t("Adjust stock")}
                  </Button>
                )}
              </p>
            </div>
          )}
          <Field
            label={t("Previous price")}
            name="old_price"
            type="number"
            step="0.01"
            min="0"
            optional
            defaultValue={val("old_price")}
          />
          <Checkbox
            label={t("We really charged the previous price")}
            hint={t("Required before a saving is shown to shoppers.")}
            name="compare_at_verified"
            defaultChecked={Boolean(p.compare_at_verified)}
          />
        </section>
        <section aria-label={t("Description")} className="panel space-y-4 p-5">
          <TextareaField
            label={t("Short description")}
            name="short_description"
            rows={2}
            maxLength={300}
            defaultValue={val("short_description")}
          />
          <TextareaField
            label={t("Full description")}
            name="description"
            rows={6}
            maxLength={5000}
            optional
            defaultValue={val("description")}
          />
        </section>
        <section aria-label={t("Specifications")} className="panel grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
          {SPECS.map(([k, l]) => (
            <Field key={k} label={t(l)} name={k} optional maxLength={200} defaultValue={val(k)} />
          ))}
        </section>
        <section aria-label={t("Photos")} className="panel space-y-4 p-5">
          <Field
            label={t("Main photo address")}
            name="image"
            defaultValue={val("image")}
            hint={t("Use only photos you have the right to use.")}
          />
          <TextareaField
            label={t("More photo addresses")}
            name="images"
            rows={3}
            optional
            hint={t("One per line.")}
            defaultValue={(Array.isArray(p.images) ? (p.images as string[]) : []).join("\n")}
          />
        </section>
        <section aria-label={t("Home page")} className="panel flex flex-wrap gap-x-8 p-5">
          <Checkbox label={t("Featured")} name="is_featured" defaultChecked={Boolean(p.is_featured)} />
          <Checkbox label={t("New arrival")} name="is_new" defaultChecked={Boolean(p.is_new)} />
          <Checkbox label={t("Popular choice")} name="is_popular" defaultChecked={Boolean(p.is_popular)} />
        </section>
        <Button type="submit" size="lg" busy={busy}>
          {t("Save product")}
        </Button>
      </form>
    );
  };
  return (
    <>
      <Breadcrumbs
        items={[
          { name: t("Products"), path: "/admin/products" },
          { name: isNew ? t("New product") : (q.data?.title ?? "…"), path: `/admin/products/${id}` },
        ]}
      />
      <PageHeading
        title={isNew ? t("New product") : (q.data?.title ?? t("Product"))}
        actions={
          q.data?.status === "published" ? (
            <ButtonLink variant="secondary" to={`/product/${q.data.slug}`}>
              {t("View in store")}
            </ButtonLink>
          ) : undefined
        }
      />
      {isNew ? form({}) : <Result q={q}>{form}</Result>}
      {Boolean(moves.data?.length) && (
        <section aria-labelledby="moves">
          <h2 id="moves" className="mb-2 text-lg">
            {t("Stock history")}
          </h2>
          <Table caption={t("Stock history")} head={[t("Date"), t("Change"), t("After"), t("Reason")]}>
            {moves.data!.map((m) => (
              <tr key={m.id}>
                <td>{formatDateTime(m.created_at)}</td>
                <td className="tabular-nums">{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                <td>{m.quantity_after}</td>
                <td>
                  {m.reason.replaceAll("_", " ")}
                  {m.note && `: ${m.note}`}
                </td>
              </tr>
            ))}
          </Table>
        </section>
      )}
      <Dialog open={adjust} onClose={() => setAdjust(false)} title={t("Adjust stock")} size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget);
            void run(async () => {
              await rpc("admin_adjust_stock", {
                p_product_id: Number(id),
                p_delta: Number(v.get("delta")),
                p_reason: v.get("reason"),
              });
              refresh();
            }, t("Stock updated")).then((ok) => ok && setAdjust(false));
          }}
          className="space-y-4"
        >
          <Field
            label={t("Change")}
            name="delta"
            type="number"
            step="1"
            required
            hint={t("For example 10 to add, or -2 to remove. A relative change is safe while orders are coming in.")}
          />
          <Field label={t("Reason")} name="reason" required minLength={3} maxLength={300} />
          <Button type="submit" busy={busy} className="w-full">
            {t("Update stock")}
          </Button>
        </form>
      </Dialog>
    </>
  );
}
