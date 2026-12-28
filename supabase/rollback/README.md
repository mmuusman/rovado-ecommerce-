# Rollback scripts

Run the newest first. Each returns the database to a state the *previously deployed* frontend works with.

| Script | Effect | Data impact |
|---|---|---|
| `20261228000700…down.sql` | Drops six indexes. The faster row rules stay: they mean the same | None |
| `20261228000600…down.sql` | Stops staff uploading product photos. Keeps the photos, because products and past orders show them | None |
| `20261228000500…down.sql` | Stops queuing and sending order emails. Keeps the record of what was sent | None |
| `20261228000400…down.sql` | Drops catalog and staff functions | None |
| `20261228000300…down.sql` | Drops checkout, order and payment functions | None |
| `20261228000200…down.sql` | Restores previous policies, status rules, category and product names, and original payment labels. **Keeps** the new tables and columns, because dropping them would destroy orders, payments and audit records created since | Names and labels restored from `private.backup_20261228_*` |
| `20261228000100…down.sql` | Restores table permissions the old site had. It deliberately does **not** restore the vulnerable function bodies or the self-promotion hole | None |

`tests/db/06-rollback.test.mjs` applies all seven after creating new-style orders and checks that the old checkout still works.
