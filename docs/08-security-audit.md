# 08. Security review

Scope: storefront, server, database rules, configuration. Guided by the OWASP Top 10. This is an internal review with automated attack tests, not an outside penetration test.

**The live site still has the P0 problems in [01](01-existing-system-audit.md) until the first migration is applied.** That migration works with the current site and can go first.

## Who might attack, and what stops them

| Threat | Defence | Proof |
|---|---|---|
| Read someone else's order | Random references, row rules, private link signed with a secret (HMAC), same answer for "wrong" and "missing" | `02`, `04`, `account.spec` |
| Become staff | Trigger, no write access to roles, `admin_set_role` needs an administrator and a recent password check; the last administrator cannot be removed | `01`, `04` |
| Change prices or totals | Priced in the database, stale totals refused | `02`, `02-payments` |
| Fake a payment | Signature and age check, amount and currency compared | `02-payments`, `payments.spec` |
| Repeat a payment message or refund | Unique event and refund keys, row locks | `03`, `02-payments` |
| Oversell by racing | Row locks, database constraint | `02` |
| Guess offer codes, order numbers, passwords | Limits per visitor; Supabase limits sign-in attempts | `02`, `05` |
| Script injection | React escaping, no raw HTML, policy with `script-src 'self'` | Hosting test, code search |
| Be framed or redirected | `frame-ancestors 'none'`; return addresses must be paths on this site | `account.spec` |
| Cross-site requests | Tokens in headers, no cookies; server accepts listed origins only | `02-payments` |
| Trick the assistant | It sees only public catalogue data, has no tools, and its text is shown as text | `03-assistant` |
| Upload bad files | Profile pictures: own folder, images only, 5 MB. Product images are addresses, not uploads | Migration 1 |
| Learn from errors | Codes and plain sentences; no internal messages | `02-payments` |

## Roles

| Permission | Admin | Store manager | Product manager | Fulfilment | Support |
|---|:-:|:-:|:-:|:-:|:-:|
| `metrics.read` | ● | ● | | | |
| `catalog.write` | ● | ● | ● | | |
| `inventory.write` | ● | ● | ● | ● | |
| `orders.read` | ● | ● | | ● | ● |
| `orders.fulfil` | ● | ● | | ● | |
| `orders.cancel`, `refunds.manage` | ● | ● | | | |
| `customers.read` | ● | ● | | | ● |
| `support.manage` | ● | ● | | | ● |
| `reviews.moderate` | ● | ● | ● | | ● |
| `promotions.manage`, `audit.read` | ● | ● | | | |
| `staff.manage`, `settings.manage` | ● | | | | |

Checked in the database on every request. The menu only hides what would be refused.

**Two-step verification:** staff can turn it on for their account, and an administrator can require it for all staff access. The rule is tested in the database. The set-up screen was **not** tested against Supabase itself.

## Secrets

- `node scripts/check-secrets.mjs --history` finds none in any commit. The old commits contain the public anon key, which is meant to be public.
- The build fails if a secret-shaped value or `localhost` appears in the site's files.
- Nothing needs rotating because of a leak. The service key in `backend/.env` is the wrong key and must be replaced, see S-09.

## Dependencies

`npm audit --omit=dev`: 0 known vulnerabilities in frontend and backend (was 5). CI repeats it.

## Remaining risks

| Risk | Level | Action |
|---|---|---|
| Live database not migrated | Critical | Owner approves migration 1 |
| Email addresses are not verified at sign-up | High before live orders | Connect an email provider, then remove the auto-confirm trigger |
| Leaked-password protection off | Medium | Turn on in Supabase, Authentication settings |
| No bot check on sign-up, contact and checkout | Medium | Limits exist; add a CAPTCHA in Supabase if abuse appears |
| Server limits are per process | Low with one instance | Use a shared limit at the edge when scaling |
| Sign-in token is in browser storage, as is normal for supabase-js | Low | Strict script policy reduces the risk |
| `style-src` allows inline styles | Low | Needed by React style attributes |
| No outside penetration test | — | Recommended before taking real payments |

No compliance certification is claimed.
