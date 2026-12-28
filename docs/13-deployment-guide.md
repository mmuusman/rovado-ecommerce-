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

### 1. Back up

The project is on Supabase's free plan, which has **no automatic backups**. Make one:

```bash
npm --prefix tests run backup
```

It asks for the connection string and password, reads the database without writing to it, and saves the structure and data to `rovado-backups` in your user folder. Then it restores the copy into a temporary local database, compares every row and rehearses migration 1 and its undo. Trust it only if it ends with `BACKUP VERIFIED`. The folder holds customer details and password hashes: keep it private.

It leaves out sessions and one-time codes, so people sign in again after a restore. To restore into a **new, empty** project: run `schema.sql` there, then `npm --prefix tests run backup:restore -- <folder>`. Restoring into a hosted project has not been tried yet; do it on staging first.

The tool is for this first backup: it recognises only the structure that is live today, so it stops working once migration 1 is applied. After that, use a paid plan's daily backups or `pg_dump`.

### 2. Close the security holes first

Read [the review](18-security-migration-review.md) first: it is a NO-GO until a backup is verified. **Do this before pushing the branch:** the repository is public, and the audit and tests describe attacks that work until this is applied.

```bash
supabase migration repair --status applied 20260923000000
```

Then apply only `20261228000100_security_lockdown.sql`. Check on the live site: sign in, open an order, add an address, place an order. The old site already asks people to sign in before checkout, so they notice nothing. Card orders are recorded as "simulated" instead of "paid". In the old admin area "Delete user" is refused: it only removed the profile and left the login working. Profile pictures must be JPEG, PNG or WebP.

Checked read-only against the live data on 28 December 2026: no negative stock, all 4 profile pictures are in their owners' folders, nothing is applied yet.

### 3. Staging

1. Create a Supabase branch, apply all migrations, deploy a Vercel preview against it.
2. Try the storage rules for profile pictures there first. They could only be tested locally with a simplified storage table.
3. Run through [the checklist](15-release-checklist.md), including a real phone.

### 4. Production

1. Apply migrations 2, 3 and 4.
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
| Data is damaged | Restore the backup into a **new** project, compare, then switch. Do not overwrite the damaged one |
| Payments misbehave | Admin → Store settings → turn off card payment. No deployment needed |

Risky features have switches in store settings: card payment, cash on delivery, guest checkout, live mode. The assistant is off without its key.

## Hosting the server

Any Node host that keeps one process running (it releases expired reservations every minute). `npm start` in `backend`, health check `/api/ready`. No host has been chosen.
