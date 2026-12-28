# 14. Operations runbook

## Daily

| Check | Where |
|---|---|
| Orders to fulfil, payment alerts, returns, messages, reviews | Admin overview, "Needs attention" |
| Low stock | Admin overview |
| Server | `GET /api/ready` returns 200 and `payments: true` when cards are on |
| Money | Reconciliation query in [06](06-payment-architecture.md) |

## What to watch

No monitoring service is connected yet. Suggested, with free tiers: an uptime check on `/` and `/api/ready`, an error tracker for the site, alerts on server logs. The server writes one JSON line per error, without personal data, with a `scope` (`request`, `assistant` or `reservations`).

| Signal | Source | Act when |
|---|---|---|
| Failed webhooks | Stripe dashboard; server log | Any for more than 15 minutes |
| Checkout failures | `storefront_events`, `checkout_failure` | Above the usual level |
| Slow or failing queries | Supabase logs and reports | Errors, or over 1 s |
| Core Web Vitals | Search Console, or Vercel Speed Insights if turned on | LCP over 2.5 s |
| Stock that does not add up | Query below | Any row |

```sql
select p.id, p.title, p.stock_quantity, sum(m.delta) as ledger from products p
join inventory_movements m on m.product_id = p.id group by p.id having p.stock_quantity <> sum(m.delta);
```

## Incidents

| Level | Example | First step | Tell |
|---|---|---|---|
| 1 | Personal data exposed, wrong charges, site down | Within 15 minutes: contain | Owner at once; the law may set deadlines for telling customers and authorities |
| 2 | Checkout or payment failing | Within 1 hour | Owner the same day |
| 3 | One feature broken, workaround exists | Next working day | Team |

Steps: note the time, contain (turn off the switch, promote the previous deployment), keep the logs, fix, check, write down what happened and what will prevent it.

### Known situations

- **A payment is not confirmed.** Look for the event in Stripe. Delivered: read `payment_events.outcome`. Not delivered: resend it from Stripe. Never set an order to paid by hand.
- **"Payment arrived after the order was cancelled".** Refund it, or contact the customer if stock allows.
- **"Amount mismatch".** Do not ship. Compare the order with Stripe.
- **Stock is wrong.** Correct it on the product page with a reason. It is logged.
- **A staff account is at risk.** Set the role to customer (works at once), sign the person out everywhere, read the activity log.
- **Site build fails, "The store database did not answer as this version expects".** The migrations are missing, Supabase is paused, or the settings are wrong. The current site stays up.

## Backups and recovery

**There is no backup of the live database.** The free plan makes none, and the owner declined one on 28 December 2026. A lost or damaged table could not be restored. A paid Supabase plan would add daily copies.

If that decision changes, these are proposed targets: lose at most 24 hours of data, recover within 4 hours, practise a restore every three months.

**Tested here:** a copy of a complete shop database was restored into a new server. Every table matched by row count and checksum, and orders, payments and permissions worked.

## Order emails

The database queues a message when an order changes; the server sends what is due every 15 seconds. Demonstration orders never send any.

- **See what was sent:** the order's page in the staff area. "Handed over" means the email service accepted it, not that it was read.
- **"Not sent":** the service refused it, or six attempts failed. Correct the cause, then press "Send again".
- **Nothing goes out:** `/api/ready` must show `emails: true`. Messages older than three days are dropped, so connecting a provider late does not send old news.

## Changing secrets

| Secret | Steps |
|---|---|
| Supabase service key | Create the new one, update the server, restart, check `/api/ready`, remove the old one |
| Stripe key | Roll in the dashboard with an overlap, update, restart |
| Webhook secret | Roll with an overlap, update, restart, send a test event |
| Guest link secret (`private.secrets`) | Changing it ends all existing guest links. Customers can still use order number and email |

## Maintenance

- **Monthly:** `npm outdated` and `npm audit` in the three folders; one pull request per group; CI must pass.
- **Quarterly:** restore practice, review staff roles, Supabase advisors.
- **Database changes:** a new migration with a matching rollback. Add first, remove in a later release.
- **Yearly:** legal pages, delivery rates, tax rules.
