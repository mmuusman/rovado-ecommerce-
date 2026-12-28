# 10. Performance report

## Size

| | Before (live) | Now | Budget |
|---|---|---|---|
| Script on the first visit, compressed | 192 KB, one file | 85.8 KB | 110 KB |
| Styles, compressed | 9 KB | 7.6 KB | 12 KB |
| Font | — | 29.2 KB | 32 KB |
| Largest part loaded later | — | 54.9 KB (sign-in library) | 65 KB |

CI fails when a budget is exceeded.

## Lighthouse, simulated slow phone

Lighthouse 13.9.1, Chrome 159, local build, 28 December 2026. One run per page on one machine. **These are lab results, not experience from real visitors.**

| Page | Performance | Accessibility | Best practices | SEO | LCP | Blocking time | CLS |
|---|---|---|---|---|---|---|---|
| Home | 98 | 100 | 100 | 100 | 0.9 s | 180 ms | 0 |
| Category | 98 | 100 | 100 | 100 | 0.9 s | 160 ms | 0 |
| Product | 100 | 100 | 100 | 100 | 0.9 s | 90 ms | 0 |
| Search | 97 | 100 | 100 | 58 * | 1.7 s | 180 ms | 0 |
| Sign-in | 99 | 100 | 100 | 58 * | 0.9 s | 130 ms | 0 |
| Cart | not measured | | | | | | |
| Product, desktop | 100 | 100 | 100 | 100 | 0.3 s | 0 ms | 0 |

\* Kept out of search engines on purpose, which Lighthouse counts as a fault.

**Not measured:** cart, and home and category on desktop. This Lighthouse version sometimes fails to record a page in Chrome 159 (`NO_NAVSTART`). The script says so and does not report a score.

**Read these with care:** the test catalogue uses a small placeholder picture. The real product photos come from other companies' servers in unknown sizes, and will make LCP slower until they are hosted and resized. The server was also on the same machine. Measure again on staging.

INP can only be measured with real visitors.

## What makes it fast

- Public pages arrive as finished HTML, with their data inside.
- Each page loads its own code. The sign-in library loads only for people with a session; the assistant only when opened.
- One font file, allowed to be skipped on a slow first visit, so text never jumps.
- Row rules are evaluated once per query, not once per row. With 20,000 orders on a local copy, a customer's order list went from 1,563 to 3 ms, and counting open orders as staff from 320 to 6 ms.
- Images have reserved space. The main picture loads first, the rest when needed.
- No third-party scripts.
- The database sends one page of results at a time.

## Next

1. Upload licensed product photos in the staff area. They are shrunk to 1200 px and served from Supabase Storage.
2. Turn on Vercel Speed Insights or use Search Console for real figures.
