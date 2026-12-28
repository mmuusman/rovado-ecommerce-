# 15. Release checklist and readiness

**ROVADO is not production-ready.** The code is written, and tested on one computer and on GitHub. The database and a preview of the site are on staging, but nobody has tried that preview by hand, and several facts and accounts that only the owner has are missing.

## Readiness matrix

Status on 28 December 2026. ✅ with evidence · 🟡 partly · ⬜ not done

| Area | Implemented | Tested | Security checked | Staging | Approved | Deployed | Verified live |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Security lockdown (migration 1) | ✅ | ✅ attacks refused, old site works | ✅ | ✅ applied, undone, re-applied, twice; 🟡 sign-in check left | ✅ 28 December 2026 | ✅ 28 December 2026 | ✅ reads and refusals; 🟡 not yet by a signed-in person |
| Catalogue, search, product pages | ✅ | ✅ | ✅ | 🟡 database, and the preview's build run locally | ⬜ | ⬜ | ⬜ |
| Cart, wishlist, compare | ✅ | ✅ | ✅ | 🟡 the preview's build run locally | ⬜ | ⬜ | ⬜ |
| Checkout and orders, demonstration | ✅ | ✅ | ✅ | 🟡 database, and the preview's build run locally | ⬜ | ⬜ | ⬜ |
| Cash on delivery | ✅ | ✅ | ✅ | 🟡 database, not the site | ⬜ | ⬜ | ⬜ |
| Card payment and refunds | ✅ | 🟡 stand-in, not Stripe | 🟡 | ⬜ | ⬜ | ⬜ | ⬜ |
| Accounts and recovery | ✅ | 🟡 stand-in for sign-in service | 🟡 email not verified | ⬜ | ⬜ | ⬜ | ⬜ |
| Two-step verification | ✅ | 🟡 rule and screens, with a stand-in for the sign-in service | ✅ enforced by the database | ⬜ | ⬜ | ⬜ | ⬜ |
| Admin area and roles | ✅ | ✅ | ✅ | 🟡 database, not the site | ⬜ | ⬜ | ⬜ |
| Delivery and tax rules | ✅ | ✅ | ✅ | ⬜ | ⬜ rates not confirmed | ⬜ | ⬜ |
| Legal and policy pages | 🟡 drafts | ✅ | — | ⬜ | ⬜ facts missing | ⬜ | ⬜ |
| Assistant | ✅ | 🟡 stand-in, not Gemini | ✅ | ⬜ | ⬜ | ⬜ | ⬜ |
| Order emails | ✅ off until a provider is connected | 🟡 stand-in, nothing really sent | ✅ | ⬜ | ⬜ | ⬜ | ⬜ |
| Accessibility | ✅ | 🟡 automated, keyboard, large text, high contrast; no screen reader | — | ⬜ | ⬜ | ⬜ | ⬜ |
| Performance and SEO | ✅ | 🟡 lab only | — | ⬜ | ⬜ | ⬜ | ⬜ |
| Rollback | ✅ | ✅ | — | ✅ migration 1 | ⬜ | ⬜ | ⬜ |
| Backup | ⛔ declined by the owner | — | — | — | — | — | — |
| Monitoring | 🟡 health checks, logs | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| CI | ✅ | ✅ all 7 jobs passed on GitHub, 28 December 2026 | — | — | — | — | — |

"Security checked" means our own review and attack tests, not an outside audit.

## What only the owner can do

### Now
- [ ] Optional: run the sign-in check on staging (`npm --prefix tests run staging:signin`, steps in [the review](18-security-migration-review.md)).
- [x] Migration 1 on the live database: approved and applied on 28 December 2026 ([results](18-security-migration-review.md)).
- [ ] Sign in on the live site, open an order and save an address.
- [ ] Turn on leaked-password protection in Supabase.
- [ ] Delete the demonstration login that was published in the old site (`demo.customer@…`), if it still exists.

### Before the new site goes live, still in demonstration mode
- [x] A preview of the site on the staging database: built and deployed 28 December 2026
- [ ] Open that preview while signed in to Vercel, and do the checks below
- [ ] Vercel: check that Production's `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are the live project's. The folder and commands work, as the preview shows

### Before taking real orders
- [ ] Legal name, address, support email and hours
- [ ] Privacy, terms, delivery, returns and warranty reviewed by someone qualified
- [ ] Tax rules and delivery rates (the 1% rate came from the old site)
- [ ] Prices, stock and specifications confirmed for the 18 products
- [ ] Product photos with permission to use them
- [ ] An email provider: a Resend account with the shop's domain verified, and its key in the server's settings. Then remove automatic confirmation of new accounts
- [ ] The real Supabase service key, and a host for the server
- [ ] A payment provider that accepts the business, or cash on delivery only
- [ ] Two-step verification for all staff
- [ ] An outside security test

## Staging checks

- [x] All migrations apply to a hosted project with live's structure and invented data (28 December 2026)
- [x] A guest can order; a visitor cannot reach anything private (`npm --prefix tests run staging:guest`)
- [ ] Sign-up, email link, password reset, sign-out everywhere, two-step set-up
- [ ] Profile picture upload; another account cannot replace it. Product photo upload by staff; a customer cannot
- [ ] One of each order email, sent to the test address
- [ ] Every Stripe case in [06](06-payment-architecture.md)
- [ ] Checkout on a real iPhone and Android phone, with the keyboard open
- [ ] Screen reader through search, product, cart and checkout
- [ ] Lighthouse with the real photos
- [ ] Rollback of the site, then of the database

## After release

- [ ] Smoke test in [13](13-deployment-guide.md)
- [ ] Watch errors and orders for the first day
- [ ] Submit the sitemap
- [ ] After a week, run the clean-up script
