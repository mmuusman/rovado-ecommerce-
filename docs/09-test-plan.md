# 09. Test plan and results

Tests never touch the hosted project. They start a real Postgres on this machine, apply the live schema and the new migrations, and use a stand-in for Supabase's web layer and for Stripe.

| Suite | Command | Last result (28 December 2026, Windows 10) |
|---|---|---|
| Types, lint, format | `npm run check` | Pass |
| Units and components | `npm test --prefix frontend` | 57 passed |
| Database, payments, server, hosting | `npm run test:db --prefix tests` | 212 passed, in about 40 seconds |
| Browser: desktop and phone, Chrome | `npm run test:e2e` | 87 passed, 2 skipped (phone-only tests on desktop) |
| Hosted staging, as a visitor | `npm run staging:guest --prefix tests` | 45 of 45 |
| Browser: Edge | `PW_CHANNEL=msedge npx playwright test` | 87 passed, 2 skipped |
| Size budgets and leaked-secret check | `npm run budgets --prefix frontend` | Pass |
| Known vulnerabilities | `npm audit --omit=dev` | 0 and 0 |
| Secrets, files and history | `node scripts/check-secrets.mjs --history` | None |
| Browser: Firefox and Safari's engine, on Windows | `ALL_BROWSERS=full npx playwright test --project=firefox --project=safari-engine` | 138 passed, 2 skipped (the same phone-only tests, in desktop Firefox) |

## The 25 journeys in the brief

| # | Journey | Test |
|---|---|---|
| 1, 3, 4, 11 | Guest finds a product, orders, returns to the order | `shopping` "a guest finds a product…" |
| 2 | Search and filters | `shopping` "search suggests…", "filters and sorting…" |
| 5 | Cart quantity | `shopping` "the cart changes quantity…" |
| 6 | Wishlist | `shopping` "the wishlist and comparison…" |
| 7, 8, 14 | Register, sign in, order history | `account` "a shopper registers…" |
| 9 | Password recovery | `account` "a forgotten password…" |
| 10 | Test payment | `payments` "an order is confirmed only after…" |
| 12 | Failed payment | `payments` "a failed payment never…" |
| 13 | Duplicate checkout | `shopping` "pressing the order button twice…" |
| 15 | Addresses | `account` "addresses can be added…" |
| 16, 17, 18 | Admin, products, stock | `admin` "a product goes from draft…" |
| 19 | Fulfilment | `admin` "an order is prepared…" |
| 20 | Refund | `admin` "a card refund needs…" |
| 21 | Phone navigation | Phone project, `quality` "touch targets…" |
| 22 | Keyboard only | `quality` "the shop can be used…" |
| 23 | Lost connection | `shopping` "losing the connection…" |
| 24 | Session expiry | `account` "an expired session…" |
| 25 | Unauthorised access | `account` "customers cannot open…", `04-permissions` |

## Final acceptance (section J)

| # | Requirement | Evidence | Result |
|---|---|---|---|
| 1 | No overselling | 40 shoppers at once, 7 units: 7 orders | Pass |
| 2 | Duplicate checkouts, no duplicate payments | 10 identical submits: 1 order; double click: 1 Stripe session | Pass |
| 3 | Unverified webhooks change nothing | Bad signature, changed body, old message refused | Pass |
| 4 | No access to other people's orders | Database and browser tests | Pass |
| 5 | Customers cannot gain staff rights | Every route tried, including the one that worked on the live site until 28 December 2026 | Pass |
| 6 | Failed payment, no paid order | Database, server and browser tests | Pass |
| 7 | Refund only once | Simultaneous requests | Pass |
| 8 | Shipping and tax follow the rules | Both sides of the threshold, by region, rounded to the cent | Pass |
| 9 | Stock consistent after failures | Ledger equals stock after all scenarios | Pass |
| 10 | Backup restoration | Local restore, every table identical | Pass locally. **The owner declined a backup of the live database** |
| 11 | Mobile checkout | 320–1920 px, emulated phone | Pass in emulation. **No real phone** |
| 12 | Works without the assistant | All journeys run without it | Pass |
| 13 | Main pages work and are accessible | Browser suite with axe | Pass, see limits in [11](11-accessibility-report.md) |
| 14 | No secrets in the site's files | Checked at every build | Pass |
| 15 | Rollback and recovery | Rollback scripts tested with new orders present | Pass locally; the undo of migration 1 also on staging |

## What the stand-ins cannot prove

- **Supabase:** the database rules are real Postgres and were repeated on a hosted project, but sign-in, email links, storage and two-step set-up go through a simplified copy.
- **Email:** messages go to a local stand-in for Resend's interface. None has really been sent.
- **Stripe:** messages are signed and checked by Stripe's own library, but no request has reached Stripe.
- **Phones:** size, touch and browser identity are emulated. The keyboard and safe areas need a real device.

These belong to staging, listed in [15](15-release-checklist.md).
