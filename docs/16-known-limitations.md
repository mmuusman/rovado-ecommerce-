# 16. Known limitations

## Missing because something outside the code is missing

| Limitation | What people see | Needs |
|---|---|---|
| No real payments | Demonstration banner, no charge | Merchant account, keys, server host |
| Order emails are off | Status on the order page only | Email provider. The feature is built and tested without one |
| New accounts are confirmed automatically | — | Email provider |
| Legal and policy pages are drafts | A clear draft notice | Facts from the owner |
| Today's product photos come from other sites | May break or be slow | Licensed photos, uploaded in the staff area |
| Assistant is off | No button | Gemini key, server host |
| No carrier connection | Tracking numbers are typed by staff and shown as such | Carrier account |

## Design choices with a cost

- Prices and stock in the page's HTML are from the last build. They refresh within moments, and checkout always uses the current price.
- A new product works at once, but gets its own HTML at the next build.
- An unknown product address answers 200 with "noindex", not 404.
- The cart belongs to one device. The wishlist follows the account.
- No installable app or offline shopping. An old price or a false "ordered" would do more harm than good.
- One currency, English only.
- No product variants. Each configuration is its own product, as in the existing data.
- Account deletion is a request that staff complete.
- Request limits on the server count per process.
- Two-step verification has no recovery codes in our screens. Someone who loses their phone needs the owner to remove the factor in Supabase.
- Photos removed from a product stay in storage, because past orders may show them.

## Accepted by the owner

- **No backup of the live database** (decided 28 December 2026). If data is lost outside our own scripts, it cannot be brought back.

## Not verified

- The hosted preview by hand. It is deployed, but Vercel shows it only to people signed in to the project. The same build was tested locally against hosted staging
- Real Supabase sign-in, uploads by a signed-in person, and email; real Stripe; real Gemini. The rest of the database and its web API has been tested on the hosted staging project
- Safari itself. Its engine is tested on Windows, which is close but not the same browser. There, Tab skips links, so reaching links by keyboard in Safari still needs checking on a Mac
- Real phones and screen readers
- Speed with real photos and real visitors

## Safe to remove, left for the owner

- `backend/data/transactions.json`: 9 made-up test records, no longer used
- `frontend/public/brands/` and `frontend/public/payments/`: 18 logos of other companies, no longer used. Permission to use them is not on record
- `frontend/public/{rovado-emblem.png,rovado-logo.png,Rovadologo.jpg}`: replaced by smaller files
- In the live database: test accounts, 12 mock orders, 2 order lines without an order
