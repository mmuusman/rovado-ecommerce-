# 13. Deployment guide

Nothing here has been run against production. Each step that changes production needs the owner's approval.

## Environments

| | Database | Site | Server | Payments |
|---|---|---|---|---|
| Local | Temporary Postgres | `npm run dev` | Included | Stand-in |
| CI | Temporary Postgres | Built and served | Included | Stand-in |
| Staging | Supabase branch or second project | Vercel preview | Second instance, `APP_ENV=staging` | Stripe test keys |
| Production | Existing project | Existing Vercel project | `APP_ENV=production` | Off until approved |

## Settings

**Site (public values only):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL` (empty when there is no server), `VITE_SITE_URL`.
**Server:** see `backend/.env.example`. Set `TRUST_PROXY_HOPS=1` behind one load balancer.

If the server has its own address, add it to `connect-src` in **both** `vercel.json` files, or browsers will block it. A test checks that the two files match.

The build reads the catalogue from Supabase and **fails if it cannot**, so an empty shop is never published. Because it calls the new functions, **the database must be migrated before the site is built.**

## Release order

### 1. Backup: declined

The project is on Supabase's free plan, which has **no automatic backups**, and the owner decided on 28 December 2026 not to make one. What protects the data instead: every migration only adds or relabels, originals of relabelled values are kept in the `private` schema, migration 1 cancels itself if a value changes, and each step has a tested undo. None of that helps against damage from outside these files. If the owner changes their mind, `npm --prefix tests run backup` makes and checks a copy; it was written for the database before migration 1 and would need adjusting now.

### 2. Close the security holes first: done

`20261228000100_security_lockdown.sql` was applied to the live project on 28 December 2026 with the owner's approval; results are in [the review](18-security-migration-review.md). Supabase recorded it under its own number. Before using the Supabase command line on live for the first time, correct the history, or it will try to apply both files again:

```bash
supabase migration repair --status applied 20260923000000 20261228000100
supabase migration repair --status reverted 20261228154021
```

Still to check on the live site, by someone with an account: sign in, open an order, add an address. The old site already asks people to sign in before checkout, so they notice nothing. Card orders are recorded as "simulated" instead of "paid". In the old admin area "Delete user" is refused: it only removed the profile and left the login working. Profile pictures must be JPEG, PNG or WebP.

Checked read-only against the live data beforehand: no negative stock, and all 4 profile pictures are in their owners' folders.

### 3. Staging

1. `rovado-staging` has all seven migrations. Check it with `npm --prefix tests run staging:guest`, then deploy a Vercel preview against it:
   - In Vercel, open the project → Environment Variables. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with staging's address and public key (Supabase → rovado-staging → API settings). Choose **Preview** only, and the branch `feat/commerce-modernization`. Leave the existing values alone: they belong to the live site.
   - `VITE_API_URL` stays out until a staging server exists. `VITE_SITE_URL` is not needed: canonical links then name the live address.
   - New values apply to new builds only, so push a commit or redeploy the preview.
   - Without these, the preview uses whatever the project already has. Against the live database the build stops, because migrations 2 to 7 are missing there.
   - Tried locally on 28 December 2026 with exactly these two values: 35 pages built; browsing, search, a guest order and its cancellation worked.
2. Upload a profile picture and a product photo there as a signed-in person (`npm --prefix tests run staging:signin` covers the first). Visitors are already refused.
   For order emails, set `EMAIL_TEST_RECIPIENT`: outside production every message goes to that address, never to a customer.
3. Run through [the checklist](15-release-checklist.md), including a real phone.

### 4. Production

1. Apply migrations 2 to 7, in order. They were applied to staging on 28 December 2026 without problems.
2. Deploy the site from the approved pull request.
3. Smoke test: home, a category, a product, search, an unknown address (must be 404), sign-in, a demonstration order, cancelling it, `/sitemap.xml`, the admin overview.
4. Rebuild the site after publishing or renaming products. A Supabase webhook to a Vercel deploy hook can do this.

### 5. About a week later

Run `supabase/post-release/20261228_remove_legacy_checkout.sql`.

## Rollback

| Problem | Do |
|---|---|
| Site is broken | Vercel → Deployments → previous one → Promote. The old site works with the new database (tested) |
| Database functions are wrong | Run `supabase/rollback` scripts, newest first. New orders and payments are kept |
| Data is damaged | **There is no backup to restore.** Stop writes (Supabase → pause, or switch off checkout), keep the damaged database as it is, and use the originals in the `private` schema and Stripe's own records |
| Payments misbehave | Admin → Store settings → turn off card payment. No deployment needed |

Risky features have switches in store settings: card payment, cash on delivery, guest checkout, live mode. The assistant is off without its key.

## Hosting the server

Any Node host that keeps one process running (it releases expired reservations every minute). `npm start` in `backend`, health check `/api/ready`. No host has been chosen.
