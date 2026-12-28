# 17. Change log

## 2.0.0 (unreleased, branch `feat/commerce-modernization`)

### Security
- The first migration is live since 28 December 2026. Everything else here is unreleased.
- Closed: customers could make themselves administrators; visitors could read any order and change its status; orders could be created with any price or as paid; reviewers' emails were public; profile pictures could be replaced by anyone.
- Removed all code that handled card numbers or invented payment results.
- Two-step verification is enforced by the database for everyone who turns it on. Before, only the sign-in page asked for the code, so a stolen password was enough through the API.
- Security headers, script policy, listed origins, request limits, roles with least privilege, activity log, password check for risky actions.

### Added
- Guest checkout, private order links, tracking, cancellation, returns
- Delivery zones, tax rules, offer codes, stock ledger, reservations
- Payment messages, reconciliation alerts, disputes, single-use refunds
- Comparison, offers page, recently viewed, search suggestions with typo tolerance
- Dark theme, phone bottom bar, filter sheet, purchase bar
- Data download and deletion request
- Order emails, off until a provider is connected; staff see each message and can send it again
- Product photo upload: shrunk in the browser, hosted by the store
- Admin: overview, orders, products, returns, support, reviews, customers and staff, offers, delivery and tax, settings, activity log
- Information pages, 404 and recovery pages
- Private Vercel previews of this branch, on the staging database
- 356 automated tests, CI, documentation. The browser tests also pass in Edge, Firefox and Safari's engine
- Staging project, with a visitor check and a sign-in and storage check for it
- Full undo for the security migration, and an optional backup tool

### Changed
- Storefront rewritten in TypeScript. Routes, accounts and data kept; nine addresses redirect
- Public pages are built as HTML
- Simulated card orders are labelled "simulated" and not counted as revenue

### Fixed late in testing
- Two-step verification could not be turned on: the page lost the code before sending it. Changing or resetting a password also failed once it was on
- Leaving a page while part of it was loading could cancel the next page in Firefox
- With text at double size, phones scrolled sideways; in high-contrast mode, main buttons had no outline
- A failed download of the assistant took the whole page down
- In Safari, closing a dialog did not return focus to the button that opened it
- On phones, screen readers and voice control got a name for the cart and wishlist links that did not match the visible word
- Order lists became slow with many orders, because the access rules were asked again for every row
- Sending an order email again after correcting it could have been refused by the provider as a duplicate

### Removed
- Invented ratings, sold counts, countdowns, offers and addresses
- Demonstration login, newsletter form that did nothing
- Old test scripts that wrote to the live database

## 1.0.0

The site at `main` `5853ea0`.
