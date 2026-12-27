import { read, write } from "@/lib/storage";
/** Guests open their order with a private link. The token sits after `#`, so it is never sent to a server log. */
const KEY = "rovado.order-access";
export const rememberOrder = (ref: string, token: string) =>
  write(KEY, { ...read<Record<string, string>>(KEY, {}, "session"), [ref]: token }, "session");
export function orderToken(ref: string): string | null {
  if (typeof window === "undefined") return null;
  const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("t");
  if (fromLink) rememberOrder(ref, fromLink);
  return fromLink ?? read<Record<string, string>>(KEY, {}, "session")[ref] ?? null;
}
