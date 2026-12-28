# 18. Security migration review

Subject: [`20261228000100_security_lockdown.sql`](../supabase/migrations/20261228000100_security_lockdown.sql) on the hosted database. Reviewed 28 December 2026.

## Decision

**NO-GO today, for one reason: there is no backup of the live database.** The migration passed every local check and a full rehearsal on a second hosted project.

It becomes **GO** when:

1. `npm --prefix tests run backup` has finished with `BACKUP VERIFIED` against the live database (needs the database password, which only the owner has).
2. The owner approves this exact file.

Advised before that, about five minutes: the [sign-in check on staging](#not-proven-yet).

Waiting has a cost: until it is applied, anyone can read and change any order, and any customer can become an administrator.

## Status of the live database

Untouched. An attempt on 28 December expired while waiting for confirmation and never ran. Checked afterwards: no migration recorded, the structure checksum is `cf5f3ba79270daedcd7374c21e144346` (identical to the local copy), and orders, order items, products and profiles have the same checksums as before the attempt.

## Every destructive-looking operation

| Kind | On | Effect on data |
|---|---|---|
| `DELETE` of rows | none | — |
| `TRUNCATE` of tables | none | The checkout function empties its own temporary list; it exists only during that checkout |
| `DROP TABLE`, `DROP COLUMN` | none | — |
| `UPDATE` 1 | `reviews.user_email`, 1 row | **The only stored value that is cleared.** The address was public. It stays on the reviewer's account; the migration checks that first and cancels itself otherwise |
| `UPDATE` 2 | `storage.buckets`, 1 row | Setting only: profile pictures must be JPEG, PNG or WebP. The 4 stored files are JPEG |
| `DROP POLICY` ×3 | `orders`, `order_items` | Permission to insert orders directly, or update them outside the functions |
| `DROP POLICY` ×7 | `storage.objects` | Permission for any customer to replace or delete anyone's picture. Replaced by one policy: own folder only |
| `DROP TRIGGER` ×2, `DROP FUNCTION` ×1 | objects this migration creates | None of them exists on live |
| `REVOKE` insert, update, delete | `orders`, `order_items` | Visitors and customers. The shop writes orders through functions |
| `REVOKE` delete | `profiles` | Everyone using the site, staff included |
| `REVOKE` truncate, references, trigger | all 9 tables | Never used by the site |
| `REVOKE` execute | 6 functions | Visitors can no longer call the order functions; nobody can call the internal ones |

`UPDATE` also appears inside two functions. They run later, when someone uses them: one changes the status of one order, the other reduces stock when an order is placed.

Also changed: four functions replaced (same names and results), three added, two triggers added, new orders default to `pending` instead of `paid`, and stock can no longer go below zero.

## Safeguards

- **All or nothing.** It fingerprints 11 tables first, compares them at the end and cancels everything if a value differs. Tested with a deleted row, a changed price and an extra row: each time nothing was applied.
- **Does not hold up the shop.** It gives up after 5 seconds if the tables are busy. On a copy with live's row counts it took under 50 ms.
- **Two ways back.** The normal rollback returns blocked features and keeps the holes closed. The [emergency script](../supabase/rollback/emergency/20261228000100_restore_original.sql) returns the database to exactly what is live today, holes included, and keeps newer orders. Tested: structure and every row identical, and the migration applies again afterwards.

## Test results

The local copy has the same structure as live: tables, functions, policies, permissions, default permissions and triggers. `tests/db/00-matches-live.test.mjs` fails if that stops being true. `postgres` has no superuser rights there, as on live.

| Check | Result |
|---|---|
| Database and server tests | 196 of 196 |
| 10 attacks before the migration | all succeed, which shows the copy has live's holes |
| The same 10 attacks after it | all refused |
| **Copy shaped like live** (29 accounts, 40 orders, 49 items, 18 products; names and contact details replaced) | every row unchanged except the review email |
| 28 customers | each sees exactly their own orders; 1,095 attempts to open someone else's were refused |
| Visitor / administrator | 0 orders / all 40 orders, 49 items, 29 customers |
| 28 customers trying to become administrator | 0 succeeded |
| 40 shoppers at once for 12 units | 12 sold, 0 left |

**The site that is live now** (`index-DP1lWo3h.js`, downloaded from rovado.vercel.app) was driven in Chrome against the copy, before and after. Of 18 actions, 17 work in both: browsing, contact, registration, sign-in, card and cash orders, stock refusal, reviews, addresses, pictures, and the staff area. The other, "Delete user", is refused afterwards on purpose. Repeat with `node tests/tools/live-site-check.mjs`.

## What people will notice

| Change | Who |
|---|---|
| Card orders say "simulated" instead of "paid". No card was ever charged | Customers and staff |
| "Delete user" shows an error. It only removed the profile; the login kept working | Staff |
| GIF, HEIC and other picture types are refused | Customers |
| A cart holding a product that no longer exists is refused instead of sold at the browser's price | Customers |

## Staging rehearsal

Done on 28 December 2026 on `rovado-staging`, a second hosted project with invented data only (29 accounts without passwords, 40 orders, 49 items, 18 products). The owner confirmed each step in Supabase's own prompt.

| Step | Result |
|---|---|
| Structure, permissions and policies compared with live | Identical (`cf5f3ba79270daedcd7374c21e144346`) |
| 10 attacks before the migration | All succeed, as on live |
| **Migration with a planted fault that alters a review** | Cancelled itself at the last step: "data changed in reviews. Nothing was applied". Structure and every row unchanged, nothing recorded |
| **Migration without the fault** | Applied. Structure is the predicted `f36e5ba32a79e1828ad1c474a191f8a1`; the stored text has the same checksum as the repository file |
| Data | Only the review's public email and the picture-type setting changed |
| 10 attacks after it | All stopped, in the database and, for a visitor, through the real web API |
| Customers | 28 of 28 see exactly their own orders; 1,090 of 1,090 attempts on other orders refused |
| Shopping and staff work | Card and cash orders, stock refusal, name, review, address, wishlist, own picture, contact form, status and price changes all work |
| 6 shoppers at the same moment for the last unit | 1 bought it, 5 waited and were refused, stock 0 |
| **Full undo**, after 2 newer orders | Structure back to live's checksum, review and picture setting as before, both orders kept |
| **Migration applied again** | All attacks stopped. Four server-only permissions were left over from the undo script: fixed, see below |

The customer and staff rows were run inside the hosted database with each person's identity, not through a signed-in browser.

## Not proven yet

1. **A real sign-in and picture upload on a hosted project.** The rules behind them are tested; Supabase's sign-in service and file storage with a signed-in customer are not. To check:
   1. In the Supabase dashboard open **rovado-staging** → Authentication → Users → Add user → Create new user. Use an invented address and a new password, and tick **Auto Confirm User**.
   2. Run `npm --prefix tests run staging:signin` and enter them. It should end with `SIGN-IN AND STORAGE VERIFIED`.
2. **A backup of the real data.** The tool is tested on copies, not yet on the live project.
3. **The corrected line of the undo script on a hosted project.** It is tested locally; staging ran the version before the correction.

## Applying it, once approved

1. Run the backup. Keep the folder private.
2. Compare live's structure with the record (`tests/harness/catalog.sql`). Stop if it differs.
3. Apply this one file. Supabase asks the owner to confirm, and the request expires after 10 minutes. Check that it names the live project.
4. The structure checksum must become `f36e5ba32a79e1828ad1c474a191f8a1`, and row counts must match.
5. Try the attacks as a visitor, and sign in, open an order and place a cash order on the live site.
6. If the shop is unusable, run the emergency script, then investigate.

## Exact difference

The complete SQL is the migration file. Its effect on the structure:

```diff
- policy  orders:       orders_insert, orders_admin_update
- policy  order_items:  order_items_insert
- policy  storage:      avatars_select_public, avatars_insert_auth, avatars_update_auth, avatars_delete_auth,
-                       "avatars insert/update/delete for authenticated"
+ policy  storage:      avatars_own_folder (signed in, own folder only)
- grant   orders        visitor: insert                     customer: insert, update, delete
- grant   order_items   visitor: insert                     customer: insert, update
- grant   profiles      customer: delete
- grant   all 9 tables  visitor and customer: truncate, references, trigger
- execute create_order_secure                               visitor, service_role, supabase_auth_admin
- execute get_order_details, update_order_status_admin      visitor, supabase_auth_admin
- execute handle_new_user, auto_confirm_user                everyone except supabase_auth_admin
- execute rls_auto_enable                                   everyone
+ function is_end_user_request, guard_profile_privileges, strip_review_email
~ function create_order_secure, get_order_details, update_order_status_admin, auto_confirm_user
+ trigger profiles.guard_profile_privileges, reviews.strip_review_email
+ check   products.stock_quantity >= 0
~ default orders.payment_status: 'paid' -> 'pending'
~ bucket  avatars: any type -> JPEG, PNG, WebP
```

## Found during this review

| Found | Where | Status |
|---|---|---|
| The local copy gave the server more rights than live and used a shortened checkout function | Test baseline | Fixed: now exact |
| Refunds would have failed on live: the server may not read `orders` there | Migration 2, not applied | Fixed and tested |
| Saving store settings would have been refused: live rejects `UPDATE` without `WHERE` | Migration 4, not applied | Fixed; a test checks every function |
| The rollback removed the 5 MB picture limit that live already had | Rollback script | Fixed |
| The full undo named the server role in its permissions, so four of them survived a later re-apply. Shoppers cannot use that role | Emergency undo script, found on staging | Fixed; the test now compares both applies |
| The guide relied on `supabase db dump`, which needs Docker | Deployment guide | Replaced by a tested tool |
