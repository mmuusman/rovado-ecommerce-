# 17. Change log

## 2.0.0 (unreleased, branch `feat/commerce-modernization`)

### Security
- Closed: customers could make themselves administrators; visitors could read any order and change its status; orders could be created with any price or as paid; reviewers' emails were public; profile pictures could be replaced by anyone.
- Removed all code that handled card numbers or invented payment results.
- Security headers, script policy, listed origins, request limits, roles with least privilege, activity log, password check for risky actions.

### Added
- Guest checkout, private order links, tracking, cancellation, returns
- Delivery zones, tax rules, offer codes, stock ledger, reservations
- Payment messages, reconciliation alerts, disputes, single-use refunds
- Comparison, offers page, recently viewed, search suggestions with typo tolerance
- Dark theme, phone bottom bar, filter sheet, purchase bar
- Data download and deletion request
- Admin: overview, orders, products, returns, support, reviews, customers and staff, offers, delivery and tax, settings, activity log
- Information pages, 404 and recovery pages
- 315 automated tests, CI, documentation
- Staging project, and a sign-in and storage check for it
- Backup tool that proves its own copy restores; full undo for the security migration

### Changed
- Storefront rewritten in TypeScript. Routes, accounts and data kept; nine addresses redirect
- Public pages are built as HTML
- Simulated card orders are labelled "simulated" and not counted as revenue

### Removed
- Invented ratings, sold counts, countdowns, offers and addresses
- Demonstration login, newsletter form that did nothing
- Old test scripts that wrote to the live database

## 1.0.0

The site at `main` `5853ea0`.
