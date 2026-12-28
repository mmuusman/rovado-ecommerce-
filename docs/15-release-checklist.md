# 15. Release checklist and readiness

**ROVADO is not production-ready.** The code is written and tested on one machine. It has not been on staging, and several facts and accounts that only the owner has are missing.

## Readiness matrix

Status on 28 December 2026. ✅ with evidence · 🟡 partly · ⬜ not done

| Area | Implemented | Tested | Security checked | Staging | Approved | Deployed | Verified live |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Security lockdown (migration 1) | ✅ | ✅ attacks refused, old site works | ✅ | 🟡 applied, undone, re-applied; sign-in check left | ⬜ | ⬜ | ⬜ |
| Catalogue, search, product pages | ✅ | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ |
| Cart, wishlist, compare | ✅ | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ |
| Checkout and orders, demonstration | ✅ | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ |
| Cash on delivery | ✅ | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ |
| Card payment and refunds | ✅ | 🟡 stand-in, not Stripe | 🟡 | ⬜ | ⬜ | ⬜ | ⬜ |
| Accounts and recovery | ✅ | 🟡 stand-in for sign-in service | 🟡 email not verified | ⬜ | ⬜ | ⬜ | ⬜ |
| Two-step verification for staff | ✅ | 🟡 rule tested, screen not | 🟡 | ⬜ | ⬜ | ⬜ | ⬜ |
| Admin area and roles | ✅ | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ |
| Delivery and tax rules | ✅ | ✅ | ✅ | ⬜ | ⬜ rates not confirmed | ⬜ | ⬜ |
| Legal and policy pages | 🟡 drafts | ✅ | — | ⬜ | ⬜ facts missing | ⬜ | ⬜ |
| Assistant | ✅ | 🟡 stand-in, not Gemini | ✅ | ⬜ | ⬜ | ⬜ | ⬜ |
| Email notifications | ⬜ no provider | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ |
| Accessibility | ✅ | 🟡 automated and keyboard | — | ⬜ | ⬜ | ⬜ | ⬜ |
| Performance and SEO | ✅ | 🟡 lab only | — | ⬜ | ⬜ | ⬜ | ⬜ |
| Backup and rollback | ✅ | 🟡 local only | — | ⬜ | ⬜ | ⬜ | ⬜ |
| Monitoring | 🟡 health checks, logs | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ |
| CI | ✅ | ⬜ every command passes on a clean copy; GitHub has not run it | — | — | — | — | — |

"Security checked" means our own review and attack tests, not an outside audit.

## What only the owner can do

### Now
- [ ] Back up the live database (`npm --prefix tests run backup`). There is no backup today.
- [ ] Run the sign-in check on staging (`npm --prefix tests run staging:signin`, steps in [the review](18-security-migration-review.md)).
- [ ] Approve migration 1 on the live database, after reading [the review](18-security-migration-review.md). The holes are open today.
- [ ] Turn on leaked-password protection in Supabase.
- [ ] Delete the demonstration login that was published in the old site (`demo.customer@…`), if it still exists.

### Before the new site goes live, still in demonstration mode
- [ ] That backup restored once into an empty Supabase project
- [ ] A staging database and preview, and the checks below
- [ ] Vercel: confirm the root folder and set the four public values

### Before taking real orders
- [ ] Legal name, address, support email and hours
- [ ] Privacy, terms, delivery, returns and warranty reviewed by someone qualified
- [ ] Tax rules and delivery rates (the 1% rate came from the old site)
- [ ] Prices, stock and specifications confirmed for the 18 products
- [ ] Product photos with permission to use them
- [ ] An email provider, then remove automatic confirmation of new accounts
- [ ] The real Supabase service key, and a host for the server
- [ ] A payment provider that accepts the business, or cash on delivery only
- [ ] Two-step verification for all staff
- [ ] An outside security test

## Staging checks

- [ ] All migrations apply to a copy of the real data
- [ ] Sign-up, email link, password reset, sign-out everywhere, two-step set-up
- [ ] Profile picture upload; another account cannot replace it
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
