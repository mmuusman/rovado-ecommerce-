# 02. Product requirements

## Vision

A fast, honest electronics shop: real specifications and prices up front, a checkout that never claims more than has happened, and staff tools that match how orders are fulfilled.

## Objectives and how they are measured

| Objective | Measure | Source |
|---|---|---|
| People can find a product | Product views per visitor; share of searches with no results | `storefront_events`, `search_catalog` |
| People can finish a purchase | Checkout starts to purchases | Admin overview, "Shopping steps" |
| Money and stock are always right | 0 oversold units, 0 unresolved payment alerts | Inventory ledger, `order_alerts` |
| Fast on phones | LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 at the 75th percentile | Needs real-visitor data after release |

No target numbers are set for sales. There is no reliable baseline: the existing orders include test and mock records.

## Who it is for

| Persona | Needs | Covered by |
|---|---|---|
| Guest shopper | Buy without an account; get back to the order | Guest checkout, private order link, `/track` |
| Registered customer | Saved addresses, order history | `/account` |
| Returning customer | Pick up where they stopped | Saved cart, recently viewed, wishlist merge on sign-in |
| Mobile-first shopper | One hand, small screen, weak signal | Bottom bar, sheets, purchase bar, offline messages |
| International shopper | Know if delivery is possible, before paying | Country list from real shipping zones; postal rules per country |
| Support agent | Find an order, answer, moderate | Orders (read), support queue, reviews |
| Product manager | Draft, publish, archive, count stock | Products, inventory ledger |
| Fulfilment operator | See what to pack, record shipment | Orders, tracking fields |
| Administrator | Staff, settings, audit | Staff roles, store settings, activity log |

## User stories and acceptance

| # | Story | Accepted when |
|---|---|---|
| 1 | As a guest I can order without registering | Order is placed with contact and address only; the link reopens it |
| 2 | As a shopper I pay what I was shown | If a price changes, checkout stops and shows the new total |
| 3 | As a shopper I am never charged twice | Repeating a checkout returns the same order |
| 4 | As a shopper I know the true payment state | "Paid" appears only after the provider's signed message |
| 5 | As a shopper I recover from errors | Typed details stay; each error says what to do |
| 6 | As a customer I see only my orders | Other references answer "not found" |
| 7 | As a customer I can take or delete my data | Download works; deletion is a request staff can track |
| 8 | As an operator I can only make valid moves | Impossible status changes are refused by the database |
| 9 | As a manager I can refund once | A repeated refund does nothing; password is asked again |
| 10 | As an administrator I control access | Role changes are logged and take effect on the next request |

Each has an automated test, listed in [09-test-plan.md](09-test-plan.md).

## Business rules

- Prices, stock, offers, tax and shipping are decided by the database. The browser only displays them.
- The store is in **demonstration mode** until every go-live condition is met. Demonstration orders say so and are never counted as revenue.
- A card order holds stock for 30 minutes (configurable), then releases it.
- A previous price is shown only when staff have confirmed it. Ratings come only from approved reviews.
- An archived product stays readable in past orders.
- Tax is zero until a rule is entered. The 1% shipping rule was carried over from the old site and is marked unverified.

## Other requirements

Performance budgets: first-visit script 110 KB, styles 12 KB, fonts 32 KB (compressed). WCAG 2.2 AA is the target. Screens from 320 to 1920 px. English only; text goes through `t()` so translations can be added. One currency at a time (USD).

## Assumptions and dependencies

| Assumption | Why it matters | Who confirms |
|---|---|---|
| Operating currency is USD | All stored prices are in USD | Owner |
| Deliveries go only to countries in the shipping zones | Others are refused at checkout | Owner |
| A payment provider will accept the business | Stripe does not list every country, see [06](06-payment-architecture.md) | Owner, Stripe |
| An email provider will be connected | Confirmation, reset and order mail depend on it | Owner |

## Not included, on purpose

Product variants (the catalogue has none), several currencies, carrier integrations, a mobile app, offline shopping, newsletter. Each needs data or accounts that do not exist.
