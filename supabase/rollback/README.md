# Rollback scripts

Run the newest first. Each returns the database to a state the *previously deployed* frontend works with.

| Script | Effect | Data impact |
|---|---|---|
| `20261228000400…down.sql` | Drops catalog and staff functions | None |
| `20261228000300…down.sql` | Drops checkout, order and payment functions | None |
| `20261228000200…down.sql` | Restores previous policies, status rules and original payment labels. **Keeps** the new tables and columns, because dropping them would destroy orders, payments and audit records created since | Labels restored from `private.backup_20261228_orders` |
| `20261228000100…down.sql` | Restores table permissions the old site had. It deliberately does **not** restore the vulnerable function bodies or the self-promotion hole | None |

`tests/db/06-rollback.test.mjs` applies all four after creating new-style orders and checks that the old checkout still works.
