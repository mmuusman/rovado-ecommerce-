import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useReauth } from "@/components/Reauth";
import { Button } from "@/components/ui/Button";
import { Stars, Table } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Badge, PageHeading } from "@/components/ui/Feedback";
import { Field, SelectField, TextareaField } from "@/components/ui/Field";
import { rpc } from "@/lib/api";
import { formatDateTime, t } from "@/lib/i18n";
import { invalidate, useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import { getSupabase, unwrap } from "@/lib/supabase";
import { useAuth } from "@/state/auth";
import { PAGE, Pager, Result, useAct, useList, type Page } from "./kit";

function Filter({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <SelectField className="w-52" label={t("Show")} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o} value={o}>
          {t(o.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase()))}
        </option>
      ))}
      <option value="">{t("All")}</option>
    </SelectField>
  );
}
const Empty = ({ children }: { children: ReactNode }) => <p className="panel p-6 text-center text-muted">{children}</p>;
const range = (page: number): [number, number] => [(page - 1) * PAGE, page * PAGE - 1];

interface ReturnRow {
  id: number;
  order_id: number;
  reason: string;
  details: string | null;
  status: string;
  resolution_note: string | null;
  created_at: string;
}
const RETURN_NEXT: Record<string, [string, string][]> = {
  requested: [
    ["approved", "Approve"],
    ["rejected", "Decline"],
  ],
  approved: [
    ["received", "Items received"],
    ["closed", "Close"],
  ],
  received: [["closed", "Close"]],
};
export function Returns() {
  const [status, setStatus] = useState("requested");
  const [page, setPage] = useState(1);
  const [step, setStep] = useState<{ row: ReturnRow; to: string; label: string } | null>(null);
  const { busy, run } = useAct();
  const { can } = useAuth();
  useSeo({ title: t("Returns"), noindex: true });
  const q = useList<ReturnRow>(`returns:${status}:${page}`, (s) => {
    let b = s.from("return_requests").select("*", { count: "exact" });
    if (status) b = b.eq("status", status);
    return b.order("created_at").range(...range(page));
  });
  return (
    <>
      <PageHeading
        title={t("Returns")}
        actions={
          <Filter
            value={status}
            options={["requested", "approved", "received", "rejected", "closed"]}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          />
        }
      >
        {t("Refunds are made from the order page once the items are back.")}
      </PageHeading>
      <Result q={q}>
        {({ items, total }) => (
          <>
            {items.length ? (
              <ul className="space-y-3">
                {items.map((r) => (
                  <li key={r.id} className="panel space-y-3 p-5">
                    <p className="flex flex-wrap items-center gap-3">
                      <Link className="link" to={`/admin/orders/${r.order_id}`}>
                        {t("Open order")}
                      </Link>
                      <Badge>{r.status}</Badge>
                      <span className="text-sm text-muted">
                        {r.reason.replaceAll("_", " ")}, {formatDateTime(r.created_at)}
                      </span>
                    </p>
                    {r.details && <p className="whitespace-pre-line text-sm">{r.details}</p>}
                    {r.resolution_note && (
                      <p className="text-sm text-muted">
                        {t("Reply")}: {r.resolution_note}
                      </p>
                    )}
                    {can("refunds.manage") && (
                      <div className="flex gap-2">
                        {RETURN_NEXT[r.status]?.map(([to, label]) => (
                          <Button key={to} variant="secondary" onClick={() => setStep({ row: r, to, label })}>
                            {t(label)}
                          </Button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{t("Nothing here.")}</Empty>
            )}
            <Pager page={page} total={total} onPage={setPage} />
          </>
        )}
      </Result>
      <Dialog open={step !== null} onClose={() => setStep(null)} title={step ? t(step.label) : ""} size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const note = new FormData(e.currentTarget).get("note");
            void run(async () => {
              await rpc("admin_update_return", { p_id: step!.row.id, p_status: step!.to, p_note: note });
              invalidate("admin:");
            }, t("Return updated")).then((ok) => ok && setStep(null));
          }}
          className="space-y-4"
        >
          <TextareaField
            label={t("Message for the customer")}
            name="note"
            optional
            maxLength={1000}
            hint={t("Shown on their order page.")}
          />
          <Button type="submit" busy={busy} className="w-full">
            {t("Save")}
          </Button>
        </form>
      </Dialog>
    </>
  );
}
interface ContactRow {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  topic: string | null;
  message: string;
  order_ref: string | null;
  reference: string | null;
  status: string;
  staff_note: string | null;
  created_at: string;
}
export function Support() {
  const [status, setStatus] = useState("open");
  const [page, setPage] = useState(1);
  const { busy, run } = useAct();
  useSeo({ title: t("Support"), noindex: true });
  const q = useList<ContactRow>(`support:${status}:${page}`, (s) => {
    let b = s.from("contacts").select("*", { count: "exact" });
    if (status) b = b.eq("status", status);
    return b.order("created_at").range(...range(page));
  });
  const save = (id: number, changes: object) =>
    run(async () => {
      await unwrap(
        (await getSupabase())
          .from("contacts")
          .update({ ...changes, updated_at: new Date().toISOString() })
          .eq("id", id),
      );
      invalidate("admin:");
    }, t("Message updated"));
  return (
    <>
      <PageHeading
        title={t("Support")}
        actions={
          <Filter
            value={status}
            options={["open", "in_progress", "resolved"]}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          />
        }
      >
        {t("Reply from your own email program. The site does not send email yet.")}
      </PageHeading>
      <Result q={q}>
        {({ items, total }) => (
          <>
            {items.length ? (
              <ul className="space-y-3">
                {items.map((c) => (
                  <li key={c.id} className="panel space-y-3 p-5">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <strong>
                        {c.first_name} {c.last_name}
                      </strong>
                      <a
                        className="link break-all"
                        href={`mailto:${c.email}?subject=${encodeURIComponent(`ROVADO ${c.reference ?? ""}`)}`}
                      >
                        {c.email}
                      </a>
                      <Badge>{c.status.replaceAll("_", " ")}</Badge>
                    </p>
                    <p className="text-sm text-muted">
                      {[c.reference, c.topic, c.order_ref, formatDateTime(c.created_at)].filter(Boolean).join(", ")}
                    </p>
                    <p className="whitespace-pre-line text-sm">{c.message}</p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void save(c.id, { staff_note: String(new FormData(e.currentTarget).get("note")) || null });
                      }}
                      className="flex flex-wrap items-end gap-2"
                    >
                      <Field
                        className="min-w-[min(13rem,100%)] flex-1"
                        label={t("Internal note")}
                        name="note"
                        optional
                        maxLength={1000}
                        defaultValue={c.staff_note ?? ""}
                      />
                      <Button type="submit" variant="secondary" disabled={busy}>
                        {t("Save note")}
                      </Button>
                      {c.status !== "in_progress" && c.status !== "resolved" && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void save(c.id, { status: "in_progress" })}
                        >
                          {t("Start")}
                        </Button>
                      )}
                      {c.status !== "resolved" ? (
                        <Button disabled={busy} onClick={() => void save(c.id, { status: "resolved" })}>
                          {t("Resolve")}
                        </Button>
                      ) : (
                        <Button variant="secondary" disabled={busy} onClick={() => void save(c.id, { status: "open" })}>
                          {t("Reopen")}
                        </Button>
                      )}
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{t("No messages here.")}</Empty>
            )}
            <Pager page={page} total={total} onPage={setPage} />
          </>
        )}
      </Result>
    </>
  );
}
interface ReviewRow {
  id: number;
  product_id: number;
  user_name: string;
  rating: number;
  title: string | null;
  comment: string;
  status: string;
  verified_purchase: boolean;
  created_at: string;
}
export function ReviewQueue() {
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const { busy, run } = useAct();
  useSeo({ title: t("Reviews"), noindex: true });
  const q = useList<ReviewRow>(`reviews:${status}:${page}`, (s) => {
    let b = s
      .from("reviews")
      .select("id,product_id,user_name,rating,title,comment,status,verified_purchase,created_at", { count: "exact" });
    if (status) b = b.eq("status", status);
    return b.order("created_at").range(...range(page));
  });
  const set = (id: number, v: string) =>
    run(
      async () => {
        await rpc("admin_moderate_review", { p_id: id, p_status: v });
        invalidate("admin:");
        invalidate("product:");
      },
      v === "approved" ? t("Review published") : t("Review rejected"),
    );
  return (
    <>
      <PageHeading
        title={t("Reviews")}
        actions={
          <Filter
            value={status}
            options={["pending", "approved", "rejected"]}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          />
        }
      >
        {t("Reject only abuse, spam, unlawful content or text unrelated to the product. A low rating is not a reason.")}
      </PageHeading>
      <Result q={q}>
        {({ items, total }) => (
          <>
            {items.length ? (
              <ul className="space-y-3">
                {items.map((r) => (
                  <li key={r.id} className="panel space-y-2 p-5">
                    <p className="flex flex-wrap items-center gap-3">
                      <Stars value={r.rating} />
                      <strong>{r.title}</strong>
                      {r.verified_purchase && <Badge tone="ok">{t("Bought here")}</Badge>}
                      <Badge>{r.status}</Badge>
                    </p>
                    <p className="whitespace-pre-line text-sm">{r.comment}</p>
                    <p className="text-sm text-muted">
                      {r.user_name}, {formatDateTime(r.created_at)},{" "}
                      <Link className="link" to={`/product/${r.product_id}`}>
                        {t("see product")}
                      </Link>
                    </p>
                    <div className="flex gap-2">
                      {r.status !== "approved" && (
                        <Button disabled={busy} onClick={() => void set(r.id, "approved")}>
                          {t("Publish")}
                        </Button>
                      )}
                      {r.status !== "rejected" && (
                        <Button variant="danger" disabled={busy} onClick={() => void set(r.id, "rejected")}>
                          {t("Reject")}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{t("No reviews here.")}</Empty>
            )}
            <Pager page={page} total={total} onPage={setPage} />
          </>
        )}
      </Result>
    </>
  );
}
interface CustomerRow {
  id: string;
  email: string;
  full_name: string | null;
  role: string;
  created_at: string;
  orders: number;
  deletion_requested: boolean;
}
const ROLES: [string, string][] = [
  ["customer", "Customer"],
  ["support_agent", "Support agent"],
  ["fulfillment_operator", "Fulfilment operator"],
  ["product_manager", "Product manager"],
  ["store_manager", "Store manager"],
  ["admin", "Administrator"],
];
export function Customers() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [change, setChange] = useState<{ row: CustomerRow; role: string } | null>(null);
  const { user, can } = useAuth();
  const guard = useReauth();
  const { run } = useAct();
  useSeo({ title: t("Customers and staff"), noindex: true });
  const q = useQuery<Page<CustomerRow>>(
    `admin:customers:${search}:${page}`,
    () => rpc("admin_customers", { p_search: search || null, p_limit: PAGE, p_offset: (page - 1) * PAGE }),
    { keepPrevious: true },
  );
  const label = (r: string) => t(ROLES.find(([k]) => k === r)?.[1] ?? r);
  return (
    <>
      <PageHeading title={t("Customers and staff")} />
      <form
        role="search"
        className="flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(String(new FormData(e.currentTarget).get("q")).trim());
          setPage(1);
        }}
      >
        <Field className="max-w-md flex-1" label={t("Name or email")} name="q" type="search" />
        <Button type="submit" variant="secondary">
          {t("Search")}
        </Button>
      </form>
      <Result q={q}>
        {({ items, total }) => (
          <>
            <Table
              caption={t("Customers and staff")}
              head={[t("Name"), t("Email"), t("Joined"), t("Orders"), t("Role")]}
            >
              {items.map((c) => (
                <tr key={c.id}>
                  <td>
                    {c.full_name || "–"}
                    {c.deletion_requested && (
                      <>
                        {" "}
                        <Badge tone="danger">{t("Asked to be deleted")}</Badge>
                      </>
                    )}
                  </td>
                  <td>{c.email}</td>
                  <td className="whitespace-nowrap">{formatDateTime(c.created_at)}</td>
                  <td>
                    {c.orders ? (
                      <Link className="link" to={`/admin/orders?q=${encodeURIComponent(c.email)}`}>
                        {c.orders}
                      </Link>
                    ) : (
                      0
                    )}
                  </td>
                  <td>
                    {can("staff.manage") && c.id !== user!.id ? (
                      <select
                        aria-label={t("Role of {name}", { name: c.email })}
                        value={c.role}
                        onChange={(e) => setChange({ row: c, role: e.target.value })}
                        className="min-h-11 rounded-control border border-control bg-surface px-2"
                      >
                        {ROLES.map(([k, l]) => (
                          <option key={k} value={k}>
                            {t(l)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Badge>{label(c.role)}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={total} onPage={setPage} />
          </>
        )}
      </Result>
      <ConfirmDialog
        open={change !== null}
        onClose={() => setChange(null)}
        title={t("Change role?")}
        body={
          change &&
          t("{who} will become: {role}. The change is recorded in the activity log.", {
            who: change.row.email,
            role: label(change.role),
          })
        }
        confirm={t("Change role")}
        onConfirm={async () => {
          const c = change!;
          setChange(null);
          await run(async () => {
            await guard(() => rpc("admin_set_role", { p_user_id: c.row.id, p_role: c.role }));
            invalidate("admin:customers");
          }, t("Role changed"));
        }}
      />
    </>
  );
}
interface AuditRow {
  id: number;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}
export function Audit() {
  const [page, setPage] = useState(1);
  useSeo({ title: t("Activity log"), noindex: true });
  const q = useList<AuditRow>(`audit:${page}`, (s) =>
    s
      .from("admin_audit_logs")
      .select("*", { count: "exact" })
      .order("id", { ascending: false })
      .range(...range(page)),
  );
  return (
    <>
      <PageHeading title={t("Activity log")}>
        {t("Sensitive changes made by staff. Entries cannot be edited from the site.")}
      </PageHeading>
      <Result q={q}>
        {({ items, total }) => (
          <>
            <Table caption={t("Activity log")} head={[t("Date"), t("Role"), t("Action"), t("Record"), t("Details")]}>
              {items.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap">{formatDateTime(a.created_at)}</td>
                  <td>{a.actor_role?.replaceAll("_", " ") ?? t("system")}</td>
                  <td>{a.action}</td>
                  <td>
                    {a.entity_type} {a.entity_id}
                  </td>
                  <td className="max-w-sm break-words text-xs">
                    {Object.entries(a.details)
                      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
                      .join("; ")
                      .slice(0, 300)}
                  </td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={total} onPage={setPage} />
          </>
        )}
      </Result>
    </>
  );
}
