# Directory: search, country, sort, compact view — plan

_Draft for review, 2026-12-13. Nothing is built yet._

## Where things stand

- `/directory/` shows **592 platforms** as cards in a masonry layout, in a random order picked once per build (`src/_data/builders.js`).
- The only control is a row of **16 category chips** (OR logic). You can't search, filter by country, sort, or change the layout, and the URL doesn't save any state.
- The data: **34 countries**, very skewed (UK 126, Germany 91, France 63, Denmark 51 … 8 countries with 1 platform). Every platform has a country and a category. 97 platforms have more than one category; only 1 has more than one country. `stage`, `tags` and `yearFounded` are empty for every platform, so they're useless as filters for now.

## Who visits, and what they're trying to do

| Visitor | Job | What helps them most |
| --- | --- | --- |
| **Checker:** a founder, a journalist, or someone about to suggest a platform | "Is *X* already listed?" | A search box that matches the name **or a pasted URL**, and a clear "not listed — suggest it" path when nothing matches |
| **Local browser** | "What's being built in my country?" | A country filter with counts; sorting or grouping by country |
| **Explorer** | "Show me dating / events / creator platforms" | Category chips with counts; combine them with country |
| **Scanner:** a researcher or a curator | "Let me see the whole list at a glance" | A compact list view: one line per platform |
| **Sharer** | "Look at all the Danish community platforms" | Filter state saved in the URL |

The Checker is the job the page serves worst today, so it goes first.

## What the visitor gets

### 1. Search (Checker): highest value
- A `type="search"` box at the top of the controls, labelled *"Search by name, website or description"*. Not autofocused, so the keyboard doesn't pop up on mobile.
- Matching is **forgiving** on purpose:
  - lowercase, with accents removed on both sides (`orth` finds *Ørth*, `tete a tete` finds *Tête-à-Tête*);
  - a pasted URL is reduced to its host (`https://www.lovoo.com/en/` → `lovoo.com`) and compared with each platform's host, so pasting a link works for checking;
  - every word must match somewhere in name, host or description;
  - **ranking:** exact name match, then name starts with the term, then name contains it, then host, then description. While a search is active, this ranking overrides the sort, so the most likely hit comes first.
- **Results that say what they mean:** "3 platforms match 'mast'". An exact name or host match gets a small "✓ Already in the directory" note on top.
- **No results** (the key moment for validation):
  > No platform matches "fooapp". It may not be in the directory yet.
  > **[Suggest "fooapp"]** · [Clear search]

  The button opens the existing *Suggest a platform* form with `builder_name` already filled in (or `builder_website`, if the search was a URL). This needs a small `prefill` argument on `window.loadForm`.
- `Esc` clears the box. Results update as you type (~120 ms debounce).

### 2. Country filter (Local browser)
- A **native `<select>`**, "All countries (592)", then the countries **A–Z with counts**, e.g. "Denmark (51)". 34 options are too many for chips, and a native select works best on mobile and with screen readers.
- Single-select. Picking several countries at once is rare, and it would cost a custom widget.
- The `?` country on one record shows as **"Unknown"** (and gets cleaned up in the data; see the end).

### 3. Category filter (Explorer): keep it, improve it
- Same chips, same colours. Add **counts** ("Dating 48") and `aria-pressed`.
- **Faceted counts:** a chip's count reflects the other active filters (country, search). Chips at 0 are dimmed but still clickable, so nothing jumps around.
- Logic: categories combine with **OR** among themselves (as now), and with **AND** across facets: `search AND country AND (cat1 OR cat2)`.
- On mobile, put the 16 chips behind a "Categories (2 selected)" disclosure so the results don't start three screens down. Desktop stays as is.

### 4. Sort
A select with:
- **Shuffled** (default). It keeps things fair: no platform gets a permanent top spot. Same build-time order as now.
- **A–Z** by name, ignoring accents.
- **By country**: groups with headings ("Denmark · 51"), groups A–Z, platforms A–Z inside each group. The one platform with two countries is grouped under its first country. With a country filter on, this works out the same as A–Z.

### 5. Compact view (Scanner)
- A toggle with two buttons: **Cards | List**. The choice is remembered in `localStorage` and the URL.
- **List** is a single column with one row per platform: **name** (links out) · host · category dots/mini chips · country. No description; the full text stays in Cards view (and could go in a `title`/expand later).
- About 8× denser than cards, so you can scan a whole country, or check for a name by eye, without scrolling for ages.
- Mobile: name and host on line 1, categories and country on line 2.

### 6. Glue that makes it all work
- **Status line + Clear all:** "Showing 42 of 592 platforms · [Clear all]", in an `aria-live="polite"` region so screen-reader users hear when results change.
- **URL state:** `?q=&country=Denmark&category=Dating,Events&sort=country&view=list`. Updated with `replaceState`, so the back button isn't flooded with history entries, and read back on load so shared links work. Filtering is purely client-side and the HTML doesn't change, so Bunny ignoring query strings in its cache key doesn't matter here.
- **Header line:** "592 platforms across 34 countries", worked out at build time. It shows the size at a glance and invites exploring.
- **Progressive enhancement:** without JS, all cards render as today and the controls stay hidden.

## Layout of the controls

```
[ Search by name, website or description ………………………… ]
[ Country ▾ ]  [ Sort: Shuffled ▾ ]            [ Cards | List ]
Category:  (Community 205) (Social marketplace 78) (Networking 52) …
Showing 42 of 592 platforms · Clear all
```
Not sticky for now. A sticky search and status line on desktop is an easy follow-up if testing shows people lose track.

## How it's built

- **Build time (`builders.js` + `builder-row.njk`):** normalise `link` (add `https://` when the scheme is missing; 193 links have none, and they're currently rendered as relative links, which is a live bug). Derive `host`. Emit `data-countries`, `data-host`, `data-search` (normalised name, host and description) on each row. Only fields that are already public; nothing new leaves the data.
- **`src/scripts/directory-query.js` (new, pure, no DOM):** `normalize`, `parseQuery` (URL vs words), `matches`, `rank`, `sort`, `facetCounts`, `readState` / `writeState`. Unit-tested with `node --test` (`tests/directory-query.test.mjs`). This is also the piece that moves almost unchanged into a Solid `createMemo` in the Phase 1 port.
- **`src/scripts/directory-filter.js`:** stays the DOM layer. It wires the controls, shows and hides rows, reorders nodes, inserts the country headings, and switches the view class. 592 nodes is cheap; there's no virtualisation and no framework.
- **`form-triggers.js`:** `loadForm(type, prefill)` fills the named fields after the form opens.

## Delivery: four small PRs, each usable on its own

1. **Search + validation path:** link normalisation, `directory-query.js` + tests, search box, ranking, status line, no-results "Suggest it" with prefill.
2. **Country filter + facets:** country select, faceted chip counts, `aria-pressed`, Clear all, URL state, header totals.
3. **Sort:** Shuffled / A–Z / By country with group headings.
4. **Compact list view:** toggle, list template/CSS, saved preference, mobile disclosure for the category chips.

**Verification for each PR:** unit tests pass; checked in the preview at desktop and mobile widths, with screenshots; keyboard-only run-through (Tab through the controls, Esc clears the search, chips toggle with Space/Enter); a shared URL brings back the same view; no-JS still lists everything.

## Data issues the search will expose (fix in Notion; not part of this work)
- Same name twice: Flashes, tangled, blento, Lovoo, Outvise, Breeze.
- Same host, different name: Glia / Glia HQ, Hostwriter / Hostwire, Sugar / Bump (`get.amo.co`), Kinzoo Chat / Kinzoo Together.
- Breeze's website field holds an email address; one platform's country is `?`.

## Open questions for you
1. **Which codebase?** `STATUS.md` says Phase 1 (the SolidStart parity rebuild) is in progress, and CLAUDE.md says not to bundle phases. My recommendation: ship this on the **live Eleventy site** (as the seating lookup was), keep all logic in the pure module, and add these features to the Phase 1 parity checklist. The alternative is building it only in the SolidStart port.
2. **Default order:** keep Shuffled (fair, encourages discovery), or default to A–Z (predictable for checking)? I'd keep Shuffled: search covers checking.
3. **Shuffle per build or per visit?** Today the order is fixed until the next deploy. Shuffling in the browser on each visit is fairer, but no-JS visitors and shared links would see a different order.
4. **List view contents:** name · host · categories · country. Is that the right set, or should a one-line description fit in?
