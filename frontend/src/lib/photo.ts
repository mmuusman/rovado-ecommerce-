export const PHOTO_TYPES = "image/jpeg,image/png,image/webp";
export const isPhoto = (f: File) => PHOTO_TYPES.split(",").includes(f.type) && f.size <= 15_000_000;

/**
 * Shrinks a photo in the browser before it is uploaded. Shoppers then download a small file, and details a camera
 * hides in the original, such as where it was taken, are left behind.
 */
export async function preparePhoto(file: File, { size, crop }: { size: number; crop: boolean }): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width: w, height: h } = bitmap;
  const side = Math.min(w, h);
  const scale = crop ? size / side : Math.min(1, size / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = crop ? size : Math.max(1, Math.round(w * scale));
  canvas.height = crop ? size : Math.max(1, Math.round(h * scale));
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff"; // transparent pictures sit on white everywhere in the shop
  c.fillRect(0, 0, canvas.width, canvas.height);
  if (crop) c.drawImage(bitmap, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  else c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.84));
  // Safari answers a request for WebP with a large PNG, so JPEG is used there.
  const webp = crop ? null : await encode("image/webp");
  const blob = webp?.type === "image/webp" ? webp : await encode("image/jpeg");
  if (!blob) throw new Error("The photo could not be read.");
  return blob;
}
