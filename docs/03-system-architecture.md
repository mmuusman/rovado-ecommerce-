# 03. System architecture

## Context

```mermaid
flowchart LR
  shopper([Shopper]) --> site
  staff([Staff]) --> site
  site[Storefront and admin<br/>static files on Vercel] -->|public key + sign-in token| db[(Supabase<br/>Postgres, Auth, Storage)]
  site -->|start payment, refund, ask| api[Payment and assistant server<br/>Express]
  api -->|service key| db
  api <-->|sessions, refunds, signed webhooks| stripe[Stripe]
  api --> gemini[Google Gemini]
```

The shop works without the server: browsing, demonstration orders and cash on delivery need only Supabase. Without it, card payment and the assistant are switched off, and the site says so.

## Decision: keep the React app, build pages as HTML

| Option | For | Against |
|---|---|---|
| Keep the plain single-page app | No change | Crawlers and link previews get an empty page; slower first view |
| Move to Next.js | Rendering per request | Rewrites routing, hosting and data loading for a catalogue of 18 products |
| **Build public pages as HTML at release time (chosen)** | Same framework, real HTML, true 404s, no server to run | Pages show prices from build time until the script refreshes them; rebuild after catalogue changes |

`frontend/scripts/prerender.mjs` renders every public page with catalogue data. The browser then takes over the same markup and refreshes price and stock. Checkout always uses the database price. Revisit this if the catalogue passes a few thousand products.

## Code structure

```
frontend/src/
  app/         routes, error boundary
  pages/       one file per screen; account/, admin/, auth/
  components/  layout/, product/, order/, ui/ (controls shared by all pages)
  state/       cart, lists, sign-in, theme, storefront settings, notifications
  lib/         API client, query cache, money, SEO, checkout rules
backend/src/   app, config, payments, assistant, database, http
supabase/      migrations/, rollback/, post-release/
tests/         db/, api/, e2e/, perf/, harness/
```

Fewer folders than the brief suggested, because the business rules live in Postgres and the server has four endpoints. No state library: a 40-line store and a small query cache cover it.

## Data flow

```mermaid
flowchart TB
  P[Page] --> Q[Query cache] --> R[rpc / table read] --> G{Row rules +<br/>permission check}
  G -->|allowed| T[(Tables)]
  G -->|refused| E[Error code and message]
  E --> P
  T --> A[Triggers: stock ledger, audit log, status history]
```

Reads by staff go through row-level security. Every write that matters goes through a function that checks permission, locks rows and records what happened.

## Sign-in and permissions

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Supabase Auth
  participant D as Database
  B->>A: email and password
  A-->>B: session (short-lived token, refresh token)
  B->>D: my_access()
  D-->>B: role and permissions
  Note over B,D: The menu follows these permissions. Every function checks them again.
  B->>D: admin_request_refund()
  D-->>B: REAUTH_REQUIRED if the last password check is over 15 minutes old
```

Roles are read from the database on each request, so removing a role works at once. Roles and permissions are listed in [08](08-security-audit.md).

## Checkout

```mermaid
sequenceDiagram
  participant B as Browser
  participant D as Database
  B->>D: quote_cart(items, address, offer)
  D-->>B: lines, shipping, tax, total
  B->>D: place_order(…, expected total, checkout key)
  D->>D: lock key, lock products in id order, price again
  alt total changed
    D-->>B: PRICE_CHANGED with the new quote
  else same key seen before
    D-->>B: the existing order
  else
    D->>D: order + lines + stock ledger + history in one transaction
    D-->>B: order reference and private link token
  end
```

## Payment confirmation

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant X as Stripe
  participant D as Database
  B->>S: POST /api/payments/session (order reference)
  S->>D: get_payable_order
  S->>X: create session, amount from the database, idempotency key
  S-->>B: address of Stripe's page
  B->>X: customer pays
  X-->>B: return to the order page ("being confirmed")
  X->>S: signed webhook
  S->>D: record_payment_event (stored once per event id)
  D->>D: compare amount and currency, then mark paid or raise an alert
  B->>D: get_order until the state changes
```

## Order states

```mermaid
stateDiagram-v2
  [*] --> pending: cash on delivery
  [*] --> payment_pending: card
  [*] --> processing: demonstration
  payment_pending --> paid
  payment_pending --> failed
  payment_pending --> cancelled: expired
  pending --> processing
  pending --> cancelled
  paid --> processing
  processing --> shipped
  processing --> cancelled
  shipped --> out_for_delivery
  shipped --> delivered
  out_for_delivery --> delivered
  paid --> refund_pending
  processing --> refund_pending
  shipped --> refund_pending
  delivered --> refund_pending
  refund_pending --> partially_refunded
  refund_pending --> refunded
```

The allowed steps are rows in `private.order_transitions`. A diagram cannot show all of them; that table is the reference.

## Notifications

Order changes always appear on the order page. Order emails are built but off, because no provider is connected.

```mermaid
sequenceDiagram
  participant O as Order change
  participant Q as private.order_emails
  participant S as Server
  participant P as Email provider
  O->>Q: trigger adds one message (never for demonstration orders)
  S->>Q: claim what is due, every 15 seconds
  S->>P: send, with a key that makes repeats harmless
  P-->>S: accepted or refused
  S->>Q: accepted, try later, or failed
```

A trigger that fails only logs a warning, so a message can never block an order. "Accepted" is not shown as "delivered". Supabase sends sign-in mail through its built-in, rate-limited service. The site never says that a message was sent when none was.

## Errors, caching, boundaries

- **Errors:** database functions fail with a stable code and a sentence for people. Unknown errors become a general message; details go to the server log without personal data.
- **Caching:** files with a hash in the name are kept for a year, HTML is always checked, database answers are held in memory for a short time per page.
- **Boundaries:** the browser is never trusted. The public key can only do what row rules and functions allow. The service key exists only on the server.
