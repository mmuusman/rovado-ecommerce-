# 18. Security migration review

Subject: [`20261228000100_security_lockdown.sql`](../supabase/migrations/20261228000100_security_lockdown.sql) on the hosted database. Reviewed 28 December 2026.

## Decision and result

**Applied to the live database on 28 December 2026, with the owner's approval of this exact file.** The recommendation was GO after every local check and a full rehearsal on a second hosted project.

**Accepted risk: there is no backup of the live database.** The owner decided on 28 December 2026 not to make one. The emergency script reverses this file, but does not help if something else damages the data.

| Checked on live | Result |
|---|---|
| Just before | Structure identical to the tested starting point, all rows as recorded earlier |
| Applied text | Identical to the repository file. Recorded by Supabase as `20261228154021 security_lockdown` |
| Orders, order items, products, profiles | Every value identical: 40, 49, 18 and 29 rows |
| Other tables, logins and files | Same numbers of rows. The migration compared every value itself and would have cancelled |
| Reviews | Identical except the public email, which is now in `private.review_emails` |
| Structure | 11 of 12 groups as predicted. The other differs by one permission, explained below |
| Visitor through the web API | 0 orders, 0 order items, 0 profiles, no email. Opening an order, changing a status and ordering without signing in: refused |
| 28 customers | Each sees exactly their own orders. 0 of 1,095 attempts on other orders succeeded. All 25 own orders open |
| Administrator | Sees all 40 orders and 29 profiles |
| Live website | Home, a product, sign-in, registration, contact and cart load without a database error |

Attacks that would write were not tried on live. The rules that stop them are the same, character for character, as the ones tested on staging. The customer and administrator rows were read inside the database with each person's identity, not through a signed-in browser.

**The one difference.** The private server role keeps permission to run `create_order_secure`. On live it had been granted by name; the test copies had it only through "everyone", and the comparison looked at who could run a function, not why. It opens nothing: shoppers cannot use that role, and the function refuses any caller who is not a signed-in customer. It was left alone, because the approval covered this file only. With that permission added, the local copy gives live's checksum exactly: `3252a613d59203c28c84ed50b52d7c8f`.

## Every destructive-looking operation

| Kind | On | Effect on data |
|---|---|---|
| `DELETE` of rows | none | — |
| `TRUNCATE` of tables | none | The checkout function empties its own temporary list; it exists only during that checkout |
| `DROP TABLE`, `DROP COLUMN` | none | — |
| `UPDATE` 1 | `reviews.user_email`, 1 row | The address was public. It is **moved, letter for letter,** to `private.review_emails`, which only the database owner can read. The migration cancels itself if the copy is missing |
| `UPDATE` 2 | `storage.buckets`, 1 row | Setting only: profile pictures must be JPEG, PNG or WebP. The 4 stored files are JPEG |
| `DROP POLICY` ×3 | `orders`, `order_items` | Permission to insert orders directly, or update them outside the functions |
| `DROP POLICY` ×7 | `storage.objects` | Permission for any customer to replace or delete anyone's picture. Replaced by one policy: own folder only |
| `DROP TRIGGER` ×2, `DROP FUNCTION` ×1 | objects this migration creates | None of them exists on live |
| `REVOKE` insert, update, delete | `orders`, `order_items` | Visitors and customers. The shop writes orders through functions |
| `REVOKE` delete | `profiles` | Everyone using the site, staff included |
| `REVOKE` truncate, references, trigger | all 9 tables | Never used by the site |
| `REVOKE` execute | 6 functions | Visitors can no longer call the order functions; nobody can call the internal ones |

`UPDATE` also appears inside two functions. They run later, when someone uses them: one changes the status of one order, the other reduces stock when an order is placed.

Also changed: a private schema with one table, four functions replaced (same names and results), three added, two triggers added, new orders default to `pending` instead of `paid`, and stock can no longer go below zero.

## Safeguards

- **All or nothing.** It fingerprints 11 tables first, compares them at the end and cancels everything if a value differs. Tested with a deleted row, a changed price, an extra row and a lost email: each time nothing was applied.
- **Does not hold up the shop.** It gives up after 5 seconds if the tables are busy. On a copy with live's row counts it took under 50 ms.
- **Two ways back.** The normal rollback returns blocked features and keeps the holes closed. The [emergency script](../supabase/rollback/emergency/20261228000100_restore_original.sql) returns the database to exactly what is live today, holes included, and keeps newer orders. Tested locally and on staging: structure and every row identical, including the reviewer's email, and the migration applies again afterwards.

## Test results

The local copy has the same structure as live: tables, functions, policies, permissions, default permissions and triggers. `tests/db/00-matches-live.test.mjs` fails if that stops being true. `postgres` has no superuser rights there, as on live.

| Check | Result |
|---|---|
| Database and server tests | 212 of 212 |
| 10 attacks before the migration | all succeed, which shows the copy has live's holes |
| The same 10 attacks after it | all refused |
| **Copy shaped like live** (29 accounts, 40 orders, 49 items, 18 products; names and contact details replaced) | every row unchanged; the review email is in the private table |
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

Done twice on 28 December 2026 on `rovado-staging`, a second hosted project with invented data only (29 accounts without passwords, 40 orders, 49 items, 18 products). The owner confirmed each step in Supabase's own prompt.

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

**Second rehearsal, with the version that keeps the email** (file checksum `a322f7126c1f02f243b8d243f4ff7b60`, line endings and trailing spaces normalised):

| Step | Result |
|---|---|
| Starting point | Structure identical to live again |
| Migration applied | Structure `f36e5ba32a79e1828ad1c474a191f8a1` as predicted. No row added or removed. The email is in the private table; visitors, customers and the server role cannot reach it |
| 10 attacks | All stopped |
| Customers and staff | 28 of 28 see exactly their own orders; a customer can order; the administrator sees all 42, changes a status and a price |
| Undo with the current script | Structure and **every row in all 12 tables checked** identical to the starting point, email included |
| Migration applied again | Same result, all attacks stopped |

The customer and staff rows were run inside the hosted database with each person's identity, not through a signed-in browser.

**The rest of the new version, on top of it.** Migrations 2 to 7 were then applied to the same project. The structure is identical to the local copy the tests use. The stored text is identical to the files, except that three functions of migrations 2 and 5 were corrected afterwards, on staging and in the files. All 10 attacks are still stopped. `npm --prefix tests run staging:guest` passes 45 checks through the real web API: a guest shops, orders and cancels, and a visitor is refused everything else. Inside the database, two-step verification, staff rights, photo upload and the email queue behave as in the local tests. Staging is left in this state.

## Not proven yet

1. **A real sign-in and picture upload on a hosted project.** The rules behind them are tested; Supabase's sign-in service and file storage with a signed-in customer are not. To check:
   1. In the Supabase dashboard open **rovado-staging** → Authentication → Users → Add user → Create new user. Use an invented address and a new password, and tick **Auto Confirm User**.
   2. Run `npm --prefix tests run staging:signin` and enter them. It should end with `SIGN-IN AND STORAGE VERIFIED`.
2. **The live site with a real account.** Someone who has one should sign in, open an order and save an address.

## If something turns out to be wrong

If the shop is unusable, run the [emergency script](../supabase/rollback/emergency/20261228000100_restore_original.sql). It brings the holes back, so correct the cause and apply the migration again the same day.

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
- execute create_order_secure                               visitor, supabase_auth_admin
- execute get_order_details, update_order_status_admin      visitor, supabase_auth_admin
- execute handle_new_user, auto_confirm_user                everyone except supabase_auth_admin
- execute rls_auto_enable                                   everyone
+ schema  private, closed to every API role
+ table   private.review_emails (review_id, user_email, moved_at)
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
| The first version cleared the public email instead of keeping it | This migration | Fixed: it is moved to a private table, and the undo puts it back |
| Later migrations overwrote old category and product names without a copy | Migration 2, not applied | Fixed: originals are kept in `private.backup_20261228_*` |
| Access rules were asked again for every row, which made order lists slow with many orders | Found by Supabase's own check on staging | Fixed in migration 7 |
| Two functions kept for the old site did not ask for the two-step code, so a stolen password could still open orders of someone who had turned it on | Migration 2, not applied to live | Fixed; the test fails without it. Every other function a customer can call was checked |
| The server role's permission to run the old checkout was granted by name on live | Test baseline, found while applying | Fixed: the copy now gives live's checksum |
| "Send again" reused the old duplicate-protection key, so the provider could refuse a corrected email | Migration 5, not applied to live | Fixed and tested |
| The guide relied on `supabase db dump`, which needs Docker | Deployment guide | Replaced by a tested, optional tool |
