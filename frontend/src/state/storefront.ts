import { rpc } from "@/lib/api";
import { useQuery } from "@/lib/query";
import type { Storefront } from "@/lib/types";
export const fetchStorefront = () => rpc<Storefront>("get_storefront");
/** Store settings: demo or live mode, currency, categories, delivery rules and contact details. */
export const useStorefront = () => useQuery<Storefront>("storefront", fetchStorefront, { staleMs: 300_000 });
