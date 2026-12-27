# 16. Known limitations

## Missing because something outside the code is missing

| Limitation | What people see | Needs |
|---|---|---|
| No real payments | Demonstration banner, no charge | Merchant account, keys, server host |
| No order emails | Status on the order page only | Email provider |
| New accounts are confirmed automatically | — | Email provider |
| Legal and policy pages are drafts | A clear draft notice | Facts from the owner |
| Product photos come from other sites | May break or be slow | Licensed photos |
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
- Staff add product pictures by address. There is no upload.

## Not verified

- Real Supabase sign-in, storage and email; real Stripe; real Gemini
- Firefox and Safari (in CI, first run pending). Chrome and Edge pass
- Real phones, screen readers, text at 200%
- Speed with real photos and real visitors
- The hosted backup

## Safe to remove, left for the owner

- `backend/data/transactions.json`: 9 made-up test records, no longer used
- `frontend/public/brands/` and `frontend/public/payments/`: 18 logos of other companies, no longer used. Permission to use them is not on record
- `frontend/public/{rovado-emblem.png,rovado-logo.png,Rovadologo.jpg}`: replaced by smaller files
- In the live database: test accounts, 12 mock orders, 2 order lines without an order
