# Rebuild 3 dinner seating lookup (seating.rebuild.net)

**Date:** 2026-12-10 · **Status:** removed 2026-12-15 · **Scope:** one-off event page, remove after Rebuild 3

## Decision
Guests scan a QR code, type their name, and see their table for the Sunday dinner.

- **Page:** `src/pages/seating.html` → `/seating/`, a standalone page with no site header, footer or forms, so it loads fast on venue Wi-Fi. It's noindex and left out of the sitemap.
- **Domain:** `seating.rebuild.net` is added to the existing `rebuild-web` Vercel project. A host-based redirect in `vercel.json` sends its root to `/seating/` (a rewrite would lose to the homepage file, because Vercel checks files before rewrites).
- **Lookup:** a Vercel function, `api/seating.js` (`POST { name }`), backed by `lib/seating-lookup.js`. It returns only the matching name(s) and table number. With more than 4 matches it asks for a fuller name instead of listing people.
- **Data:** the guest list is **not in git**, because the repo is public. It lives in the `SEATING_TABLES` Vercel env var as JSON: `{ "1": ["Full Name", ...], ... }`. The local copy is `seating.local.json` (gitignored through `*.local.json`).

## Why not the Bunny edge script
Every other server-side endpoint is in the Bunny edge script. Bunny's CDN caches GET responses and ignores the query string (see the working-groups incident). The edge script is also redeployed by hand. A Vercel function ships with this PR and needs nothing cached.

## Privacy
- Names are POSTed, so they never appear in URLs or access logs. The function logs nothing about the query.
- Responses are `Cache-Control: no-store`.

## Removal
After the event: delete the page, the function, the redirect and its headers, the `SEATING_TABLES` env var, and the `seating.rebuild.net` domain and DNS record.

Removed on 2026-12-15, after the dinner: the page, function, lookup library, tests, redirect and headers are gone from the repo. The `SEATING_TABLES` env var, the `seating.rebuild.net` project domain and its DNS record are deleted.
