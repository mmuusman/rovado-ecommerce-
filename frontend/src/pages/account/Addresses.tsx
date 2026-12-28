import { MapPin } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Alert, Badge, EmptyState, ErrorState, Loading, PageHeading } from "@/components/ui/Feedback";
import { Checkbox, Field, SelectField } from "@/components/ui/Field";
import { asApiError } from "@/lib/api";
import { countryName, t } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import { getSupabase, unwrap } from "@/lib/supabase";
import { useAuth } from "@/state/auth";
import { useStorefront } from "@/state/storefront";
import { toast } from "@/state/toast";

export interface SavedAddress {
  id: string;
  full_name: string;
  phone: string | null;
  address_line: string;
  city: string;
  state: string | null;
  postal_code: string;
  country: string;
  is_default: boolean;
}
export default function Addresses() {
  const { user } = useAuth();
  const uid = user!.id;
  const { data: store } = useStorefront();
  useSeo({ title: t("Addresses"), noindex: true });
  const { data, error, refetch } = useQuery<SavedAddress[]>(`addresses:${uid}`, async () =>
    unwrap((await getSupabase()).from("addresses").select("*").order("is_default", { ascending: false })),
  );
  const [editing, setEditing] = useState<Partial<SavedAddress> | null>(null);
  const [removing, setRemoving] = useState<SavedAddress | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (error && !data) return <ErrorState error={error} retry={() => void refetch()} />;
  if (!data) return <Loading />;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const country = store?.countries.find((c) => c.code === v.country);
    if (country?.postal_pattern && !new RegExp(country.postal_pattern).test(v.postal_code!.trim()))
      return setProblem(t("Enter a valid postal code, for example {x}.", { x: country.postal_example ?? "" }));
    const row = {
      full_name: v.full_name!.trim(),
      phone: v.phone!.trim() || null,
      address_line: v.address_line!.trim(),
      city: v.city!.trim(),
      state: v.state!.trim() || null,
      postal_code: v.postal_code!.trim(),
      country: v.country!,
      is_default: v.is_default === "on" || data.length === 0,
    };
    setBusy(true);
    setProblem(null);
    try {
      const s = await getSupabase();
      if (row.is_default)
        await unwrap(s.from("addresses").update({ is_default: false }).eq("user_id", uid).eq("is_default", true));
      await unwrap(
        editing?.id
          ? s.from("addresses").update(row).eq("id", editing.id)
          : s.from("addresses").insert({ ...row, user_id: uid }),
      );
      await refetch();
      setEditing(null);
      toast(t("Address saved"));
    } catch (x) {
      setProblem(asApiError(x).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await unwrap((await getSupabase()).from("addresses").delete().eq("id", removing!.id));
      await refetch();
      toast(t("Address deleted"));
    } catch (x) {
      toast(asApiError(x).message, { tone: "error" });
    }
  };
  const known = new Set(store?.countries.map((c) => c.code));
  const current = editing?.country;
  return (
    <>
      <PageHeading
        title={t("Addresses")}
        actions={
          <Button
            onClick={() => {
              setProblem(null);
              setEditing({});
            }}
          >
            {t("Add address")}
          </Button>
        }
      >
        {t("Saved addresses fill in the checkout for you.")}
      </PageHeading>
      {!data.length ? (
        <EmptyState icon={MapPin} title={t("No saved addresses")}>
          {t("Add one to check out faster next time.")}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {data.map((a) => (
            <li key={a.id} className="panel flex flex-col gap-3 p-5">
              <address className="flex-1 text-sm not-italic leading-relaxed">
                <span className="flex items-center gap-2 font-semibold">
                  {a.full_name}
                  {a.is_default && <Badge tone="ok">{t("Default")}</Badge>}
                </span>
                {a.address_line}
                <br />
                {[a.city, a.state, a.postal_code].filter(Boolean).join(", ")}
                <br />
                {countryName(a.country)}
                {a.phone && (
                  <>
                    <br />
                    {a.phone}
                  </>
                )}
              </address>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  aria-label={t("Edit address for {name}, {city}", { name: a.full_name, city: a.city })}
                  onClick={() => {
                    setProblem(null);
                    setEditing(a);
                  }}
                >
                  {t("Edit")}
                </Button>
                <Button
                  variant="danger"
                  aria-label={t("Delete address for {name}, {city}", { name: a.full_name, city: a.city })}
                  onClick={() => setRemoving(a)}
                >
                  {t("Delete")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.id ? t("Edit address") : t("Add address")}
      >
        <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            className="sm:col-span-2"
            label={t("Full name")}
            name="full_name"
            required
            minLength={2}
            autoComplete="name"
            defaultValue={editing?.full_name}
          />
          <Field
            className="sm:col-span-2"
            label={t("Street address")}
            name="address_line"
            required
            minLength={3}
            autoComplete="street-address"
            defaultValue={editing?.address_line}
          />
          <Field
            label={t("Town or city")}
            name="city"
            required
            minLength={2}
            autoComplete="address-level2"
            defaultValue={editing?.city}
          />
          <Field
            label={t("State / province / region")}
            name="state"
            optional
            autoComplete="address-level1"
            defaultValue={editing?.state ?? ""}
          />
          <Field
            label={t("Postal code")}
            name="postal_code"
            required
            autoComplete="postal-code"
            defaultValue={editing?.postal_code}
          />
          <SelectField
            label={t("Country")}
            name="country"
            required
            autoComplete="country"
            defaultValue={current ?? store?.countries[0]?.code}
          >
            {current && !known.has(current) && <option value={current}>{countryName(current)}</option>}
            {store?.countries.map((c) => (
              <option key={c.code} value={c.code}>
                {countryName(c.code)}
              </option>
            ))}
          </SelectField>
          <Field
            className="sm:col-span-2"
            label={t("Phone")}
            name="phone"
            type="tel"
            optional
            autoComplete="tel"
            defaultValue={editing?.phone ?? ""}
          />
          <Checkbox
            className="sm:col-span-2"
            label={t("Use as my default address")}
            name="is_default"
            defaultChecked={editing?.is_default}
          />
          {problem && (
            <Alert tone="danger" className="sm:col-span-2">
              {problem}
            </Alert>
          )}
          <Button type="submit" busy={busy} className="sm:col-span-2">
            {t("Save address")}
          </Button>
        </form>
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("Delete this address?")}
        body={removing && `${removing.address_line}, ${removing.city}`}
        confirm={t("Delete")}
        danger
        onConfirm={remove}
      />
    </>
  );
}
