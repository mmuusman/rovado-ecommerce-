# 06. Payment architecture

**State today:** demonstration mode. No card is charged, and orders say so. Card payment has been tested against a local stand-in for Stripe, **not against Stripe itself**, because the project has no real Stripe keys.

## Can this business use Stripe?

Not confirmed. The old site showed an address in Islamabad. Stripe's own list decides, and third-party guides say businesses registered in Pakistan cannot open a standard account. Check before anything else:

- <https://stripe.com/global>
- <https://docs.stripe.com/projects/paid-tier-countries.md>
- <https://www.worldfirst.com/sasia/blog/business-banking-insights/stripe-guide-south-asia/> (third party)

If Stripe is not possible, the database side stays as it is. `record_payment_event` takes a provider name, so another provider needs only a new version of `backend/src/payments.js`. Cash on delivery needs no provider.

## Modes

| | Demonstration | Live |
|---|---|---|
| Set by | `store_settings.payment_mode = 'demo'` (default) | `'live'`, refused until every go-live condition is met |
| Card payment | Not offered | Offered when `card_enabled` and the server is configured |
| Orders | `is_demo`, "Simulated, not charged", not counted as revenue | Real |
| Banner | On every page | None |

| `APP_ENV` | Stripe key accepted |
|---|---|
| `development`, `staging` | Test keys only. A live key is ignored with a warning |
| `production` | Live keys only. A test key is ignored with a warning |

## Go-live conditions, checked by the database

Legal name and address; support email; policies confirmed; return window; tax confirmed; catalogue confirmed; a payment method enabled; webhook verified when cards are on; two-step verification required for staff; a verified delivery method.

## Rules

1. Card details are typed only on Stripe's page. They never reach our site, server or database.
2. The amount comes from the order in the database. Anything the browser sends is ignored.
3. Only a message signed by Stripe changes payment status. Returning from Stripe's page proves nothing; the order shows "being confirmed".
4. Every request to Stripe has an idempotency key: `refund-<id>` for refunds, the order for sessions.
5. The webhook reads the original bytes, checks signature and age, and answers with an error if the database is down, so Stripe sends it again.

## What happens to each message

| Message | Result |
|---|---|
| Payment succeeded, amount and currency match | Order paid |
| Same message again | Ignored |
| Failure after success | Ignored |
| Wrong amount or currency | Not marked paid, alert |
| Second payment for one order | Alert: refund the extra one |
| Payment after cancellation | Recorded, alert |
| Payment expired | Order failed, stock returned |
| Matches no order | Alert |
| Refund succeeded or failed | Recalculated from all refunds, so order of arrival does not matter |
| Refund made in Stripe's dashboard | Recorded |
| Dispute opened, won or lost | Payment state updated, alert |

Alerts appear on the admin overview until someone resolves them.

## Refunds

Staff need `refunds.manage` and a password check in the last 15 minutes. The database records the request under a unique key and refuses more than was paid. The server then sends exactly that record to Stripe. The order becomes "refunded" only when Stripe confirms. Unshipped goods return to stock once.

Partial capture is not used: the full amount is captured at payment.

## Reconciliation

Daily, compare Stripe's balance report with:

```sql
select o.public_ref, o.total, o.payment_status,
  (select sum(amount) from payments p where p.order_id = o.id and status = 'succeeded') as received,
  (select sum(amount) from refunds r where r.order_id = o.id and status = 'succeeded') as refunded
from orders o where not o.is_demo and o.created_at > now() - interval '2 days' order by o.id;
```

## Before turning cards on

1. Account approved. Test keys on staging, webhook at `https://<api>/api/payments/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.payment_failed`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.closed`.
2. With Stripe's test cards: pay, decline, extra authentication, abandon, refund in part, refund in full, dispute.
3. Compare every result with the order page and the admin area.
4. Only then set live keys, `card_enabled`, and live mode.

Receipts show what was ordered and paid. They are not tax invoices: that needs the legal name, tax number and the rules of the country where the business is registered.

No PCI DSS claim is made. Using Stripe's hosted page reduces what the business must do, but the owner still has to complete Stripe's questionnaire.
