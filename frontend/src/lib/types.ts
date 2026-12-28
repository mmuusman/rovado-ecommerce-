export type Stock = "in" | "low" | "out" | "unavailable";
export interface ProductCard {
  id: number;
  slug: string;
  title: string;
  brand: string | null;
  image: string | null;
  price: number;
  summary: string | null;
  compare_at: number | null;
  is_new: boolean;
  stock: Stock;
  category: { name: string; slug: string } | null;
  rating: { average: number; count: number } | null;
}
export interface Review {
  id: number;
  name: string;
  rating: number;
  title: string | null;
  comment: string;
  verified: boolean;
  at: string;
}
export interface Product extends ProductCard {
  sku: string | null;
  description: string | null;
  images: string[];
  max_qty: number;
  updated_at: string;
  specs: { label: string; value: string }[];
  reviews: Review[];
  related: ProductCard[];
}
export interface CatalogResult {
  total: number;
  items: ProductCard[];
  facets: {
    brands: { name: string; count: number }[];
    price_min: number | null;
    price_max: number | null;
    has_ratings: boolean;
  };
}
export interface Suggestion {
  slug: string;
  title: string;
  price: number;
  image: string | null;
  category: string | null;
}
export interface Country {
  code: string;
  postal_pattern: string | null;
  postal_example: string | null;
  postal_required: boolean;
  region_required: boolean;
  region_label: string;
}
export interface Storefront {
  payment_mode: "demo" | "live";
  currency: string;
  guest_checkout: boolean;
  max_qty_per_line: number;
  return_window_days: number | null;
  policies_confirmed: boolean;
  order_emails: boolean;
  legal_entity_name: string | null;
  postal_address: string | null;
  support_email: string | null;
  support_phone: string | null;
  support_hours: string | null;
  payment_methods: PaymentMethod[];
  countries: Country[];
  shipping: {
    zone: string;
    countries: string[];
    name: string;
    price: number;
    free_over: number | null;
    min_days: number | null;
    max_days: number | null;
  }[];
  categories: { name: string; slug: string; description: string | null; count: number }[];
}
export type PaymentMethod = "demo" | "cod" | "card";
export interface QuoteLine {
  product_id: number;
  title: string | null;
  slug: string | null;
  sku: string | null;
  image: string | null;
  unit_price: number | null;
  qty: number;
  line_total: number;
  max_qty: number;
  state: "ok" | "unavailable" | "out_of_stock" | "over_limit" | "insufficient_stock";
}
export interface ShippingOption {
  id: number;
  name: string;
  price: number;
  min_days: number | null;
  max_days: number | null;
}
export interface Quote {
  currency: string;
  payment_mode: "demo" | "live";
  lines: QuoteLine[];
  all_available: boolean;
  subtotal: number;
  discount: number;
  coupon: { code: string; valid: boolean; message: string } | null;
  shipping_options: ShippingOption[] | null;
  shipping_method: ShippingOption | null;
  shipping: number | null;
  taxes: { name: string; rate_bps: number; amount: number }[] | null;
  tax: number | null;
  total: number;
  ships_to_country: boolean;
}
export interface Address {
  full_name: string;
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postal_code: string;
  country: string;
  phone?: string;
}
export interface Order {
  id: number;
  ref: string;
  status: string;
  payment_status: string;
  payment_method: string;
  is_demo: boolean;
  currency: string;
  created_at: string;
  updated_at: string;
  reserved_until: string | null;
  carrier: string | null;
  tracking_number: string | null;
  subtotal: number;
  discount: number;
  coupon_code: string | null;
  shipping: number;
  shipping_method: string | null;
  tax: number;
  total: number;
  items: {
    product_id: number | null;
    title: string;
    slug: string | null;
    sku: string | null;
    image: string | null;
    price: number;
    qty: number;
  }[];
  history: { status: string; note: string | null; at: string }[];
  refunded: number;
  can_cancel: boolean;
  can_return: boolean;
  email?: string;
  notes?: string | null;
  shipping_address?: Partial<Address>;
  returns?: { id: number; status: string; reason: string; resolution_note: string | null; created_at: string }[];
  refunds?: { amount: number; status: string; created_at: string }[];
}
export interface AdminOrder extends Order {
  next_statuses: string[];
  payments: {
    id: number;
    provider: string;
    provider_ref: string;
    amount: number;
    currency: string;
    status: string;
    created_at: string;
  }[];
  events: { kind: string; outcome: string; at: string }[];
  internal_notes: { body: string; author: string | null; at: string }[];
  emails: { id: number; kind: string; status: "queued" | "sending" | "accepted" | "failed" | "expired"; at: string }[];
  alerts: { id: number; kind: string; detail: string | null; resolved_at: string | null }[];
}
export type Permission =
  | "metrics.read"
  | "catalog.write"
  | "inventory.write"
  | "orders.read"
  | "orders.fulfil"
  | "orders.cancel"
  | "refunds.manage"
  | "customers.read"
  | "support.manage"
  | "reviews.moderate"
  | "promotions.manage"
  | "staff.manage"
  | "settings.manage"
  | "audit.read";
export interface Access {
  role: string;
  permissions: Permission[];
  /** Two-step verification is needed before anything else. */
  mfa_required: boolean;
  /** It is set up, so the next step is the code. Otherwise it still has to be turned on. */
  code_required: boolean;
}
