# 05. Database design

Postgres 17 on Supabase. Definitions are in `supabase/migrations`; this page explains them.

## Tables

```mermaid
erDiagram
  profiles ||--o{ addresses : has
  profiles ||--o{ orders : places
  profiles ||--o{ wishlist : saves
  categories ||--o{ products : contains
  products ||--o{ order_items : "sold as"
  products ||--o{ inventory_movements : "ledger"
  products ||--o{ reviews : receives
  orders ||--|{ order_items : contains
  orders ||--o{ order_status_history : records
  orders ||--o{ payments : "paid by"
  orders ||--o{ refunds : "refunded by"
  orders ||--o{ return_requests : "returned by"
  orders ||--o{ order_alerts : raises
  orders ||--o{ order_notes : "staff notes"
  orders ||--o{ payment_events : "provider messages"
  promotions ||--o{ coupon_redemptions : used
  orders ||--o{ coupon_redemptions : applies
  shipping_zones ||--o{ shipping_methods : offers
```

| Group | Tables |
|---|---|
| Existing, extended | `profiles`, `addresses`, `products`, `categories`, `orders`, `order_items`, `wishlist`, `reviews`, `contacts` |
| Orders and money | `order_status_history`, `order_notes`, `order_alerts`, `payments`, `payment_events`, `refunds`, `return_requests` |
| Stock and offers | `inventory_movements`, `promotions`, `coupon_redemptions` |
| Rules | `store_settings` (one row), `shipping_zones`, `shipping_methods`, `tax_rules`, `country_rules`, `role_permissions` |
| Records | `admin_audit_logs`, `account_requests`, `storefront_events` |
| Private schema (no API access) | `order_transitions`, `rate_limits`, `secrets`, `order_emails`, `review_emails`, `backup_20261228_orders`, `_products`, `_categories` |

**Not added:** `brands` (a text column is enough for five brands), `product_variants` (no product has any), `carts` (the cart lives on the device; prices never do).

## Rules the database enforces

- **Money** is `numeric(12,2)` with a currency code. It becomes minor units only when sent to Stripe, using each currency's own number of decimals.
- **Stock** cannot go below zero. Every change adds a line to `inventory_movements`; a test checks that the ledger adds up to the stock on hand.
- **Orders:** one per checkout key. Products are locked in id order, so simultaneous checkouts wait instead of overselling or deadlocking.
- **Reservations:** card orders hold stock until `reserved_until`. The payment server releases expired ones every minute, each exactly once. Without that server there are no card orders, so nothing is reserved.
- **Payments:** unique per provider reference, events unique per event id. Rows cannot be changed through the API.
- **Order steps** follow `private.order_transitions`.
- **Products** used in orders cannot be deleted. Archiving hides them.

## Who can read and write

Row-level security is on for every table in `public`.

| Data | Visitor | Customer | Staff |
|---|---|---|---|
| Products, categories | Published | Published | All, with `catalog.write` |
| Orders, lines, history | By private link or number + email | Own | `orders.read` |
| Payments, events, alerts, notes | — | — | `orders.read` |
| Profiles, addresses | — | Own | Profiles: `customers.read` |
| Reviews | Approved | Approved and own | `reviews.moderate` |
| Support messages | — | Own | `support.manage` |
| Settings, roles, audit log | Public subset by function | Same | Matching permission |

Orders, payments, refunds and roles have no direct write access for anyone. Functions change them after checking permission.

Someone who turned on two-step verification gets nothing personal until the code has been entered: a restrictive policy on eight tables and the matching functions check `second_step_done()`.

## Migrations

| Order | File | Effect | Old site keeps working |
|---|---|---|---|
| 0 | `20260923000000_baseline_live_schema` | Replica of today's live schema, for local use. **Mark as applied on the hosted project, do not run it** | — |
| 1 | `20261228000100_security_lockdown` | Closes the P0 holes | Yes, tested on its own and with the others |
| 2 | `20261228000200_commerce_schema` | New tables, rules, roles | Yes, tested |
| 3 | `20261228000300_commerce_functions` | Checkout, orders, payments | Yes, tested |
| 4 | `20261228000400_catalog_and_admin_functions` | Catalogue, staff functions | Yes, tested |
| 5 | `20261228000500_order_emails` | Queues order emails, hands them to the server | Yes, tested |
| 6 | `20261228000600_product_photos` | Storage for product photos | Yes, tested |
| 7 | `20261228000700_query_speed` | Row rules evaluated once per query, six indexes. No rule changes | Yes, tested |
| Later, by hand | `post-release/20261228_remove_legacy_checkout` | Removes what only the old site used | No, on purpose |

Changes only add; nothing is dropped until the old site is gone. Values that are corrected (12 mock orders become "simulated"; category names, product titles and addresses are tidied) are first copied to `private.backup_20261228_*`, and reviewers' emails to `private.review_emails`.

`supabase/rollback` undoes each step. A test applies all of them with new orders present and checks that the old checkout still works. Rollback does not reopen the security holes.

## Retention

| Data | Kept |
|---|---|
| Orders, payments, refunds | Kept. The legal period depends on the country of the business: **owner to confirm** |
| Rate-limit counters | One day |
| Visit counts (with consent, no personal data) | No automatic deletion yet |
| Account deletion requests | Until staff complete them |

Deletion is a tracked request, because orders may have to be kept for tax. Staff complete it in the Supabase dashboard.
