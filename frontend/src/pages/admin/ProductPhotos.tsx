import { ImageUp } from "lucide-react";
import { useState } from "react";
import { ProductImage } from "@/components/product/ProductImage";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Feedback";
import { Field, TextareaField } from "@/components/ui/Field";
import { t } from "@/lib/i18n";
import { isPhoto, PHOTO_TYPES, preparePhoto } from "@/lib/photo";
import { uuid } from "@/lib/storage";
import { getSupabase } from "@/lib/supabase";
import { isImageUrl } from "./kit";

const lines = (v: string) =>
  v
    .split(/\n/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Uploads are shrunk first, then hosted by the store. Addresses can still be typed, for photos hosted elsewhere. */
export function ProductPhotos({ main: startMain, more: startMore }: { main: string; more: string[] }) {
  const [photos, setPhotos] = useState({ main: startMain, more: startMore.join("\n") });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const all = [photos.main.trim(), ...lines(photos.more)].filter(Boolean);
  const arrange = ([main = "", ...more]: string[], message: string) => {
    setPhotos({ main, more: more.join("\n") });
    setSaid(message);
  };
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setProblem(null);
    if (files.some((f) => !isPhoto(f)))
      return setProblem(t("Choose JPEG, PNG or WebP photos smaller than 15 MB each."));
    setBusy(true);
    const added: string[] = [];
    try {
      const store = (await getSupabase()).storage.from("product-photos");
      for (const file of files) {
        const blob = await preparePhoto(file, { size: 1200, crop: false });
        const path = `${uuid()}.${blob.type === "image/webp" ? "webp" : "jpg"}`;
        // The name is never reused, so browsers may keep the file for a year.
        const { error } = await store.upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
        if (error) throw error;
        added.push(store.getPublicUrl(path).data.publicUrl.replace(window.location.origin, ""));
      }
    } catch {
      setProblem(t("Some photos could not be uploaded. Please try those again."));
    }
    if (added.length)
      arrange([...all, ...added], t("Photos added: {n}. Save the product to keep them.", { n: added.length }));
    setBusy(false);
  };
  return (
    <section aria-label={t("Photos")} className="panel space-y-4 p-5">
      {problem && <Alert tone="danger">{problem}</Alert>}
      {all.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {all.map((src, i) => (
            <li key={`${src}-${i}`} className="w-32 space-y-1 text-center text-sm">
              <ProductImage
                src={isImageUrl(src) ? src : null} // a mistyped address must not be loaded, only reported on saving
                alt={t("Photo {n}", { n: i + 1 })}
                size={128}
                className="size-32 rounded border border-line"
              />
              {i === 0 ? (
                <p className="grid min-h-11 place-items-center font-semibold">{t("Main photo")}</p>
              ) : (
                <Button
                  variant="ghost"
                  aria-label={t("Make photo {n} the main photo", { n: i + 1 })}
                  onClick={() => arrange([src, ...all.filter((_, x) => x !== i)], t("Main photo changed"))}
                >
                  {t("Make main")}
                </Button>
              )}
              <Button
                variant="ghost"
                aria-label={t("Remove photo {n}", { n: i + 1 })}
                onClick={() =>
                  arrange(
                    all.filter((_, x) => x !== i),
                    t("Photo removed"),
                  )
                }
              >
                {t("Remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-control px-4 text-sm font-semibold focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-brand hover:bg-sunken">
          <ImageUp aria-hidden className="size-5" />
          {busy ? t("Uploading…") : t("Upload photos")}
          <input
            type="file"
            multiple
            accept={PHOTO_TYPES}
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              void upload([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </label>
        <p className="text-sm text-muted">{t("Use only photos you have the right to use.")}</p>
      </div>
      <p role="status" className="text-sm empty:hidden">
        {said}
      </p>
      <Field
        label={t("Main photo address")}
        name="image"
        value={photos.main}
        onChange={(e) => setPhotos({ ...photos, main: e.target.value })}
      />
      <TextareaField
        label={t("More photo addresses")}
        name="images"
        rows={3}
        optional
        hint={t("One per line.")}
        value={photos.more}
        onChange={(e) => setPhotos({ ...photos, more: e.target.value })}
      />
    </section>
  );
}
