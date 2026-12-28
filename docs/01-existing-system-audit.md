# 01. Audit of the existing system

**Baseline:** `main` at `5853ea0`, the site at <https://rovado.vercel.app/>, and the hosted Supabase project (read-only queries). Audited 27–28 December 2026.
**Method:** source review, live pages at desktop and 375 px, HTTP responses, catalogue queries, and attacks run against a local replica of the live database schema. No attack, order or write was made against production.

Old source files are quoted as they are on `main`. "Fixed" means fixed on `feat/commerce-modernization`. **The live database received the first migration on 28 December 2026, which closes the findings marked "Closed on live". The live website is still the old one until the owner releases this branch.**

## 1. Inventory

### Routes (old)

`/`, `/category`, `/search`, `/cellphones`, `/laptops`, `/product`, `/product/:id`, `/cart`, `/wishlist`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/callback`, `/contact`, `/about`, `/checkout`, `/profile`, `/profile/orders`, `/profile/orders/:orderId`, `/profile/address`, `/admin`, `/admin/products`, `/admin/orders`, `/admin/users`. Any other address silently redirected to `/`.

Every one still works. Nine moved and redirect permanently; see [12-seo-audit.md](12-seo-audit.md).

### Components (old)

Few shared components, large pages: `components/Layout.jsx` (1,131 lines), `pages/Home.jsx` (1,787), `Profile.jsx` (1,422), `CategoryListing.jsx` (1,126), `ProductDetail.jsx` (1,114), `CategoryProductsPage.jsx` (1,061), `Checkout.jsx` (943), `admin/AdminProducts.jsx` (638). Contexts for auth, cart, wishlist and loading. `data/products.js` held invented products used as a fallback.

### API (old, `backend/src`)

| Endpoint | Purpose | Verdict |
|---|---|---|
| `GET /api/health` | Health | Kept |
| `GET /api/payment/config` | Mock Stripe settings | Removed |
| `POST /api/payment/validate-card`, `create-payment-intent`, `confirm-payment`, `checkout` | Received raw card numbers and returned a made-up success | Removed |
| `GET /api/payment/transactions` | Listed all transactions, no sign-in | Removed |
| `/api/admin/*` (9 endpoints) | Products, orders, users | Replaced by database functions |
| `GET /api/deals` | Deals | Replaced by `get_public_offers` |
| `POST /api/chat` | Gemini chat | Replaced by `/api/assistant` |

The live site called these at `http://localhost:4000`, so none of them ever worked for a visitor.

### Database (live)

Tables: `products` (18), `categories` (2), `orders` (40, of which 10 guest and 12 marked mock), `order_items` (49, 2 orphaned), `profiles` (29, 1 admin), `addresses`, `wishlist`, `reviews` (1), `contacts` (1). No migration history was recorded. The one migration in the repository, `20261021_auth_orders_rls.sql`, was never applied. A replica of the live schema is now `supabase/migrations/20260923000000_baseline_live_schema.sql`.

### Dependencies (old)

React 18.3, React Router 6, Vite 5, Tailwind 3, Lucide, supabase-js, `@stripe/stripe-js`; Express 4, `stripe`, `@google/genai`. `npm audit --omit=dev`: frontend 2 (1 high), backend 3 (2 high, 1 moderate). No automated tests, type checks, lint or CI.

### Features found working, partly working or not working

| Area | State on the live site |
|---|---|
| Sign-up, sign-in, profile, addresses, wishlist, order list | Worked |
| Catalogue | Real products from Supabase, with invented extras (sold counts, ratings, colour prices) |
| Checkout | Recorded an order as paid without any payment |
| Search and filters | Partly: some counts and filters were decoration |
| Assistant, deals, admin through the server | Did not work (`localhost`) |
| Newsletter form, "30-day trial", several links | Did nothing |

## 2. Findings

**P0** critical security, financial or data integrity · **P1** broken essential commerce · **P2** significant usability, reliability or performance · **P3** polish. Everything listed was confirmed by the evidence given.

### P0

| ID | Location | Finding and evidence | Impact on people | Fix | Verified by | Status |
|---|---|---|---|---|---|---|
| S-01 | `profiles_update_own` policy | A signed-in customer can set `role = 'admin'` on their own profile. Attack succeeds on the replica | Anyone can take over the store and all customer data | Trigger refuses role changes; roles change only through `admin_set_role` | `01-live-holes`, `04-permissions` | Fixed. **Closed on live 28 December 2026** |
| S-02 | `update_order_status_admin()` | Callable without signing in, no permission check. Attack succeeds | A stranger can mark any order delivered or cancelled | Permission check, then removed after release | `01-live-holes` | Fixed. **Closed on live 28 December 2026** |
| S-03 | `get_order_details()` | Returns any order by number, without signing in, with name, address, phone and email. Order numbers count up from 1 | Every customer's personal details can be harvested | Owner or staff only; new public references are random | `01-live-holes` | Fixed. **Closed on live 28 December 2026** |
| S-04 | `create_order_secure()` | Trusts the buyer id, the price of unknown items and the payment result sent by the browser | Orders in other people's names, for $0.01, marked paid | Prices, totals, tax and identity come from the database | `01-live-holes`, `02-checkout-stock` | Fixed. **Closed on live 28 December 2026** |
| S-05 | `orders_insert` policy, `payment_status` default | A customer can insert an order row directly, already "paid" and "delivered" | False orders shipped as if paid | Direct writes to orders revoked | `01-live-holes` | Fixed. **Closed on live 28 December 2026** |
| S-06 | `Checkout.jsx:258`, `paymentRoutes.js:41-119`, `stripeService.js:241-283` | Card number and security code sent to a custom endpoint; success invented; browser reports "succeeded" | Card data mishandled; orders look paid when nobody paid | Code removed. Card entry only on Stripe's page; paid only after a signed webhook | `02-payments`, `payments.spec` | Fixed |
| S-07 | `paymentRoutes.js:220` | Transaction list readable by anyone who reaches the server | Financial data exposed | Removed | Code search | Fixed |
| S-08 | `create_order_secure()` | Stock read without a lock. Two buyers bought the same last unit on the replica | Overselling | Row locks in a fixed order, plus a database rule against negative stock | 40 shoppers, 7 units, 7 sold | Fixed. **Closed on live 28 December 2026** |
| S-09 | `backend/.env` | `SUPABASE_SERVICE_ROLE_KEY` holds the public anon key; Stripe keys are placeholders | Server cannot work securely | The server detects this and keeps payments off | `01-config` | **Owner must supply real keys** |
| S-10 | `auto_confirm_user()` trigger | Every sign-up is confirmed without an email check | Accounts can be opened with someone else's address | Removal prepared, needs an email provider first | — | **Open, owner action** |

### P1

| ID | Location | Finding and evidence | Fix | Status |
|---|---|---|---|---|
| C-01 | 9 places, e.g. `Home.jsx:1645`, `AdminOrders.jsx:38` | The live bundle calls `http://localhost:4000` | Database functions; server address is configuration | Fixed |
| C-02 | `vercel.json` | Every address returns 200 with the same page, including unknown pages, `robots.txt` and `sitemap.xml` | Real pages, real 404s | Fixed |
| C-03 | `Cart.jsx:76-78`, `Layout.jsx:873` | Charges 1% shipping and 2% "tax" while advertising free shipping over $199 | One rule set in the database, editable by staff | Fixed; **owner must confirm the rates** |
| C-04 | `AuthContext.jsx:119` | Demo account sign-in built into the public bundle | Removed | Fixed; **owner should delete that account** |
| C-05 | `Checkout.jsx` | A retry or double click could create two orders | One key per checkout, checked in the database | Fixed |
| C-06 | `App.jsx` | No page for errors, lost connection, expired session, sold-out items | Added, with a way forward on each | Fixed |

### P2

| ID | Finding and evidence | Fix | Status |
|---|---|---|---|
| Q-01 | One 743 KB script (192 KB compressed) for every page | Split by page; 85 KB compressed on first visit | Fixed |
| Q-02 | One title for all pages, no descriptions, empty HTML for crawlers | Public pages are built as HTML | Fixed |
| Q-03 | Accessibility: 8 unnamed buttons on the product page, no `<main>`, white text on green at 3.3:1 | Rebuilt; checked with axe | Fixed, see [11](11-accessibility-report.md) |
| Q-04 | Invented content: "sold" counts, seeded ratings (142 shown, 1 real review), $569 colour options on a $1,399 phone, "Snack Tray" offers, a countdown at "-02 d", a promotion that expired on 25/5/2024, "30-days trial", Lorem ipsum | Removed or replaced with stored facts | Fixed |
| Q-05 | Three different addresses and conflicting phone numbers (Brooklyn twice, Islamabad) | Removed; shown only once staff enter real details | **Owner must supply** |
| Q-06 | No security headers except HSTS | Policy without inline scripts, plus the usual set | Fixed |
| Q-07 | Vulnerable dependencies (5) | Updated; 0 remain | Fixed |
| Q-08 | Functions with a changeable search path (Supabase advisor) | Fixed path on every function | Fixed. Closed on live 28 December 2026 |
| Q-09 | Leaked-password protection is off (Supabase advisor) | Dashboard setting | **Owner action** |
| Q-10 | Product photos are loaded from other companies' sites; no licence on record | Host licensed photos | **Owner must supply** |
| Q-11 | Reviewers' email addresses are public | Column emptied and closed | Fixed. Closed on live 28 December 2026 |
| Q-12 | Any signed-in user can delete anyone's profile picture | Owner's folder only | Fixed. Closed on live 28 December 2026 |

### P3

| ID | Finding | Status |
|---|---|---|
| E-01 | No comparison, offers, returns or data-download features | Added |
| E-02 | No dark theme | Added |
| E-03 | Unused images: 13 brand logos, 5 card-brand logos, 3 old logo files | Kept; safe to delete, see [16](16-known-limitations.md) |
| E-04 | 2 order lines with no order, 12 mock orders in the live data | Kept. Mock orders are relabelled "simulated" and excluded from revenue |

## 3. Backlog order

Priority followed the P0 → P3 order: lockdown migration, trustworthy checkout and payments, shop pages, quality, then enhancements. What is left for the owner is in [15-release-checklist.md](15-release-checklist.md).
