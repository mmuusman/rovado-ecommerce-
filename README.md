# ROVADO

An electronics shop: storefront, staff area, and a small payment server. React, TypeScript, Supabase, Express, Stripe.

> **Status:** demonstration store, not released. No real orders or payments. Picking this up again? Start with [the handoff](docs/19-final-handoff.md). See also [what is left before release](docs/15-release-checklist.md).

## Run it

Needs Node 20.19 or newer. No accounts, keys or Docker.

```bash
npm run setup
```

```bash
npm run dev
```

Opens <http://localhost:5173> with its own temporary database, sample products and a stand-in for Stripe. Test accounts are in `tests/harness/legacy-seed.sql`.

To use a real Supabase project, copy `frontend/.env.example` to `frontend/.env.local`, then run `npm run dev --prefix frontend`. The project must have the migrations.

## Check it

| Command | What |
|---|---|
| `npm run check` | Types, lint, format |
| `npm test` | Units, components, database, payments |
| `npm run test:e2e` | The whole shop in Chrome, desktop and phone, with accessibility checks |
| `npm run build` | Production build. Needs a database with the migrations |

## Where things are

| Folder | Content |
|---|---|
| `frontend/` | Storefront and staff area |
| `backend/` | Payments, order emails and assistant. Optional: the shop works without it |
| `supabase/` | Database: migrations, rollback, and a script to run after release |
| `tests/` | Tests and the local stack |
| `docs/` | [Audit](docs/01-existing-system-audit.md) · [Requirements](docs/02-product-requirements.md) · [Architecture](docs/03-system-architecture.md) · [Design](docs/04-design-system.md) · [Database](docs/05-database-design.md) · [Payments](docs/06-payment-architecture.md) · [API](docs/07-api-reference.md) · [Security](docs/08-security-audit.md) · [Tests](docs/09-test-plan.md) · [Performance](docs/10-performance-report.md) · [Accessibility](docs/11-accessibility-report.md) · [SEO](docs/12-seo-audit.md) · [Deployment](docs/13-deployment-guide.md) · [Operations](docs/14-operations-runbook.md) · [Release](docs/15-release-checklist.md) · [Limitations](docs/16-known-limitations.md) · [Changes](docs/17-change-log.md) · [Security migration review](docs/18-security-migration-review.md) · [Handoff](docs/19-final-handoff.md) |

## Two rules

1. The browser never decides a price, a total, a role or whether something was paid. The database does.
2. Never run tests or experiments against the live database.
