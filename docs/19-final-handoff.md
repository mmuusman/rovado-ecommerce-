# 19. Handoff

State on 28 December 2026. Branch `feat/commerce-modernization`, [pull request 1](https://github.com/mmuusman/rovado-ecommerce-/pull/1) into `main`, open and not merged. No secrets are in this document or the repository.

**In one line:** the new shop is built and tested, runs as a private preview on invented data, and is not released. The live site is still the old one, on a live database whose security holes are closed.

## 1. Architecture

| Part | What | Where |
|---|---|---|
| Storefront and staff area | React 18, TypeScript, Vite. Public pages are written as HTML at build time | `frontend/`, Vercel |
| Database | Supabase Postgres. Prices, stock, totals, permissions and order states are decided here | `supabase/migrations` |
| Payment, email and assistant server | Express. **Optional and not hosted anywhere yet** | `backend/` |
| Tests | A temporary local Postgres with stand-ins for sign-in, Stripe, Resend and Gemini | `tests/` |

Details: [architecture](03-system-architecture.md), [database](05-database-design.md), [payments](06-payment-architecture.md).

## 2. Finished features

- **Shop:** home, categories, search with typo tolerance and filters, product pages, offers, wishlist, comparison, recently viewed, dark theme, phone navigation, information pages, real 404s, sitemap
- **Buying:** cart, offer codes, guest checkout, stock reservation, one order per checkout however often it is sent, private order links, tracking, cancellation, returns
- **Account:** registration, sign-in, recovery, two-step verification, profile, addresses, orders, data download, deletion request
- **Staff:** overview, orders, products and photos, returns, support, reviews, customers and roles, offers, delivery and tax, settings, activity log
- **Built but switched off:** card payment and refunds, order emails, assistant

## 3. Status

| Part | Status |
|---|---|
| Frontend | Complete for a demonstration store. Type check, lint and tests pass |
| Backend | Complete and tested against stand-ins. Never run against real Stripe, Resend or Gemini, and has no host |
| Live website | The old site, built from `main` at `5853ea0`. Unchanged |

## 4. Migrations

| File | Live `mubgaawxyyeeksznyztp` | Staging `dwdhbqkwpigxrnsfealj` |
|---|---|---|
| `20260923000000_baseline_live_schema` | **Never run it here.** It describes what was already there | Applied |
| `20261228000100_security_lockdown` | Applied 28 December 2026, recorded as `20261228154021` | Applied |
| `20261228000200` to `20261228000700` | **Not applied.** Each needs the owner's approval | Applied |

Before using the Supabase command line on live, repair its history as in [the deployment guide](13-deployment-guide.md), or it will try to apply files again.

## 5. Production and staging

| | Production | Staging |
|---|---|---|
| Data | Real accounts, 40 orders, 18 products | Invented |
| Site | Old site, rovado.vercel.app | New site, Vercel preview |
| Structure | Migration 1 only | All seven, plus test helpers in the schema `staging_tools` |
| Payments, emails, assistant | Imitation card form that charges nothing | Off. Orders are labelled as demonstrations |

## 6. Vercel

- Project `rovado-ecommerce`, team `usman-e15c`. Pushing to the branch builds a preview; **merging into `main` builds production.**
- Preview address: <https://rovado-ecommerce-git-feat-commerce-modernization-usman-e15c.vercel.app>. It opens only for people signed in to Vercel with access to the project.
- Install, build and output are set in `vercel.json` (`npm ci`, `npm run build`, `frontend/dist`).
- **Which database a build uses:** `frontend/preview-env.ts` gives previews of this branch the staging project's public values. Production and other branches use the values set in Vercel, which were not changed. If the branch is renamed, change the name there too.
- Production cannot be published by accident with the wrong database: the build stops if migrations 2 to 7 are missing. `ALLOW_OFFLINE_BUILD` exists for local use; do not set it on Vercel.

## 7. Tests on GitHub

Seven jobs run on every push to the pull request: types, lint and units; database, permissions and payments; secrets and vulnerabilities; Chrome desktop; Chrome phone; Firefox; Safari's engine. Current results are on the [pull request](https://github.com/mmuusman/rovado-ecommerce-/pull/1/checks).

## 8. Evidence

All from 28 December 2026.

| Check | Result |
|---|---|
| GitHub, commits `f335a0d` and `b61d30e` | 7 of 7 jobs passed on each |
| Local, same code | 217 database and server tests, 57 unit and component tests, types, lint and format: all pass |
| Vercel preview, commit `f335a0d` | Built and deployed. Two earlier builds failed because they used the live project |
| The same build served locally with `vercel.json` rules, using hosted staging | Chrome desktop 37 of 37, Chrome phone 38 of 38, Firefox 32 of 32, Safari's engine 32 of 32: every public page, 404, sign-in walls, wishlist, comparison and theme. Automated accessibility checks on five pages, in Chrome only. No page errors. Staging was the only outside address |
| Guest order there | Placed and cancelled |
| Visitor attacks on hosted staging | `staging:guest` passed: prices, orders, roles and private data are refused |
| Live database, read-only | Orders, products and profiles identical to before migration 1; row rules on every table; no negative stock |
| Secrets, including history | None found |

**Not done:** the hosted preview itself has not been opened, because Vercel asks for a sign-in. Registration, sign-in, profile, addresses and the staff area are tested with a stand-in for Supabase's sign-in service, not against hosted staging. No real phone, screen reader, card, email or assistant was used.

Older results and methods: [test plan](09-test-plan.md), [security migration review](18-security-migration-review.md), [performance](10-performance-report.md), [accessibility](11-accessibility-report.md).

## 9. Known problems

No open critical defect is known in the new shop. On the **old live site**, until the new one is released:
- it shows an imitation card form. Nothing is charged, but nobody should type a real card there
- "Delete user" in its staff area is refused, on purpose
- new accounts are accepted without checking the email address; this is also true of the new shop until an email provider is connected

Limits by design are in [known limitations](16-known-limitations.md).

## 10. Missing integrations and credentials

| Needed | For | Where it goes |
|---|---|---|
| Real Supabase service key (`backend/.env` holds the public one) | Server | The server host's settings only |
| A host for the server | Cards, emails, assistant | — |
| Merchant account that accepts the business. Check Stripe's country list first | Card payment | Server settings, plus a webhook |
| Resend account with a verified domain | Order emails, checking new accounts | Server settings and Supabase |
| Gemini key | Assistant | Server settings |

## 11. What blocks release

1. The owner's approval of migrations 2 to 7 on live, and of the release itself
2. Someone trying the hosted preview, including registration and sign-in with a real account
3. Legal name, address, support contact, and reviewed policies
4. Confirmed prices, stock, tax and delivery rates; product photos with permission to use them
5. For real orders: a payment method the business can use, an email provider, two-step verification for staff, an outside security test

A release in demonstration mode needs only 1 and 2. The full list is the [release checklist](15-release-checklist.md).

## 12. Decisions waiting for the owner

- Release first as a demonstration, or wait until real orders are possible
- Card provider, or cash on delivery only
- Whether to stay without a backup. Declined on 28 December 2026; do not ask again without new facts

## 13. Next steps, in order

1. Open the preview while signed in to Vercel. Register, sign in, save an address, order, cancel, and look at it on a real phone.
2. On the live site, sign in, open an order and save an address. This confirms migration 1 with a real account.
3. Fix what these find, on this branch.
4. Fill in the business facts in the staff area under Settings.
5. Ask the owner to approve the release. Then, in one sitting: migrations 2 to 7 on live in order, compare the data before and after, merge the pull request, run the smoke test in [the deployment guide](13-deployment-guide.md).
6. A week later, run `supabase/post-release/20261228_remove_legacy_checkout.sql`, also with approval.

## 14. Commands

```bash
git switch feat/commerce-modernization && git pull
npm run setup
npm run dev
npm run check
npm test
npm run test:e2e
npm --prefix tests run staging:guest
npm --prefix tests run staging:signin
```

`staging:guest` and `staging:signin` need `tests/.env.staging` (not in git) with `STAGING_URL` and `STAGING_KEY`, both public values from Supabase → rovado-staging → API settings. To build locally the way the preview is built:

```bash
VERCEL_ENV=preview VERCEL_GIT_COMMIT_REF=feat/commerce-modernization npm run build
```

Do not run `npm --prefix tests run backup`: the owner declined it.

## 15. Rollback and recovery

| Problem | Do |
|---|---|
| New site is broken after release | Vercel → Deployments → the previous production one → Promote. The old site works with the new database |
| A migration from 2 to 7 is wrong | Run the matching scripts in `supabase/rollback`, newest first. Orders are kept |
| Migration 1 breaks the live shop | `supabase/rollback/emergency/20261228000100_restore_original.sql`. **It reopens the security holes**, so correct and reapply the same day |
| Data is lost some other way | There is no backup to restore |

More in the [operations runbook](14-operations-runbook.md). Rules that always apply: no live change, merge or release without the owner's explicit approval, and no tests against the live database.
