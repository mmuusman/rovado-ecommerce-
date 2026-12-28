# 12. SEO audit

## Before

Every address, including mistakes, returned 200 with the same empty page. One title for the whole site, no descriptions, no `robots.txt` or `sitemap.xml` (both returned the home page).

## Now

| Item | State |
|---|---|
| HTML with content, without running scripts | All public pages |
| Title, description, canonical address | One per page |
| Structured data | Site search, products with price and availability, breadcrumbs. No ratings unless reviews are approved. No organisation details until the owner supplies them |
| `sitemap.xml` | Written at each build from the catalogue |
| `robots.txt` | Written at each build |
| Unknown addresses | Real 404 |
| Social previews | Image, title, description |

## What is listed in search engines

| Listed | Not listed |
|---|---|
| Home, categories, products, offers, order tracking, help, contact, about, payment, cookies, accessibility | Search, cart, checkout, account, orders, wishlist, compare, sign-in, admin. Also privacy, terms, delivery, returns and warranty, until an administrator confirms them |

Filtered category addresses point to the plain category as their canonical address.

## Moved addresses (permanent redirects)

| Old | New |
|---|---|
| `/cellphones`, `/laptops` | `/category/cellphones`, `/category/laptops` |
| `/category` | `/categories` |
| `/product` | `/search` |
| `/faq` | `/help` |
| `/profile`, `/profile/orders`, `/profile/address` | `/account/profile`, `/account`, `/account/addresses` |
| `/admin/users` | `/admin/customers` |
| `/product/<number>` | Still opens the product, whose canonical address uses its name |

## Limits

- An unknown `/product/…` or `/category/…` returns 200 with "noindex", because a product added after the last build must still open. Search engines may report a "soft 404". Rebuilding after catalogue changes keeps this rare.
- Prices in the HTML are from the last build. Search engines may show an old price until the next one.
- Legal and policy pages are marked as drafts, and kept out of search engines, until an administrator confirms them.
- Nothing has been submitted to Search Console.

Tested by `quality` "search engines get real pages…" and `04-hosting`.
