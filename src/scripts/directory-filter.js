/**
 * Directory page: search and category filters.
 * The matching and ranking rules live in directory-query.js (window.DirectoryQuery);
 * this file only reads the page, wires the controls and shows/hides/reorders cards.
 */

const CATEGORY_ORDER = [
  "Bundled",
  "Social marketplace",
  "Creator platform",
  "Location",
  "Resource sharing",
  "Dating",
  "Networking",
  "Forum",
  "Messaging",
  "Groups",
  "Video sharing",
  "Photo sharing",
  "Microblogging",
  "Community",
  "Events",
  "Other",
];

const SEARCH_DELAY_MS = 120;

class DirectoryFilter {
  constructor() {
    this.Q = window.DirectoryQuery;
    this.grid = document.querySelector(".builders-masonry");
    this.filterContainer = document.getElementById("category-filters");
    this.searchWrap = document.getElementById("directory-search-wrap");
    this.searchInput = document.getElementById("directory-search");
    this.statusBar = document.getElementById("directory-status-bar");
    this.status = document.getElementById("directory-status");
    this.clearButton = document.getElementById("directory-clear");
    this.notice = document.getElementById("directory-notice");
    this.noticeTitle = document.getElementById("directory-notice-title");
    this.noticeBody = document.getElementById("directory-notice-body");
    this.noticeActions = document.getElementById("directory-notice-actions");

    this.items = Array.from(document.querySelectorAll(".builder-row")).map((row, order) => {
      const name = row.dataset.builderName || "";
      const host = row.dataset.host || "";
      const description = row.querySelector(".builder-desc")?.textContent.trim() || "";
      return {
        row,
        wrapper: row.parentElement,
        order,
        name,
        categories: (row.dataset.categories || "")
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean),
        index: this.Q ? this.Q.indexPlatform({ name, host, description }) : null,
      };
    });
    this.indexed = this.items.map((item) => item.index);

    this.query = "";
    this.activeFilters = new Set();
    this.orderKey = "";
    this.searchTimer = null;

    this.init();
  }

  init() {
    if (!this.Q || !this.grid || !this.filterContainer || this.items.length === 0) return;

    this.categories = this.collectCategories();

    // Restore a shared or bookmarked view (?q=…&category=…).
    const state = this.Q.readState(window.location.search);
    this.query = state.q;
    state.categories.filter((c) => this.categories.includes(c)).forEach((c) => this.activeFilters.add(c));

    this.renderFilters();
    this.initSearch();

    this.clearButton.addEventListener("click", () => this.clearAll());

    this.searchWrap.hidden = false;
    this.statusBar.hidden = false;
    this.render();
  }

  /** Unique categories in the data, in the curated order; unknown ones last, A–Z. */
  collectCategories() {
    const found = new Set(this.items.flatMap((item) => item.categories));
    return Array.from(found).sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a);
      const ib = CATEGORY_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }

  initSearch() {
    this.searchInput.value = this.query;

    this.searchInput.addEventListener("input", () => {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => this.setQuery(this.searchInput.value), SEARCH_DELAY_MS);
    });

    this.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.searchInput.value) {
        e.preventDefault();
        e.stopPropagation();
        this.searchInput.value = "";
        this.setQuery("");
      } else if (e.key === "Enter") {
        // Nothing to submit; apply immediately instead of waiting for the debounce.
        e.preventDefault();
        clearTimeout(this.searchTimer);
        this.setQuery(this.searchInput.value);
      }
    });
  }

  setQuery(value) {
    clearTimeout(this.searchTimer);
    if (value === this.query) return;
    this.query = value;
    this.render();
  }

  clearAll() {
    this.query = "";
    this.searchInput.value = "";
    this.activeFilters.clear();
    this.render();
    this.searchInput.focus();
  }

  showAllCategories() {
    this.activeFilters.clear();
    this.render();
  }

  // ---------------------------------------------------------------- category chips

  renderFilters() {
    this.filterContainer.innerHTML = "";
    this.filterContainer.setAttribute("role", "group");
    this.filterContainer.setAttribute("aria-label", "Filter by category");
    this.categories.forEach((category) => {
      this.filterContainer.appendChild(this.createFilterButton(category));
    });
  }

  createFilterButton(category) {
    const button = document.createElement("button");
    const colors = getCategoryColors(category);

    button.type = "button";
    button.className = "filter-button";
    button.dataset.category = category;
    button.dataset.bgColor = colors.bg;
    button.dataset.textColor = colors.text;
    button.setAttribute("aria-pressed", "false");

    const textSpan = document.createElement("span");
    textSpan.textContent = category;
    button.appendChild(textSpan);

    const xIcon = document.createElement("span");
    xIcon.className = "filter-x hidden";
    xIcon.setAttribute("aria-hidden", "true");
    xIcon.innerHTML = "&times;";
    button.appendChild(xIcon);

    button.addEventListener("click", () => {
      if (this.activeFilters.has(category)) this.activeFilters.delete(category);
      else this.activeFilters.add(category);
      this.render();
    });

    return button;
  }

  updateButtonState(button, isActive) {
    const xIcon = button.querySelector(".filter-x");
    button.className = isActive
      ? `filter-button ${button.dataset.bgColor} ${button.dataset.textColor}`
      : "filter-button";
    button.setAttribute("aria-pressed", String(isActive));
    if (xIcon) xIcon.classList.toggle("hidden", !isActive);
  }

  // ---------------------------------------------------------------- rendering

  inCategories(item) {
    if (this.activeFilters.size === 0) return true;
    return item.categories.some((c) => this.activeFilters.has(c));
  }

  render() {
    const parsed = this.Q.parseQuery(this.query);
    const searching = parsed.kind !== "empty";

    // Search across all categories first, so we can tell the visitor about matches
    // that the category filters are hiding.
    const hits = this.Q.search(this.indexed, parsed);
    const visible = hits.filter((hit) => this.inCategories(this.items[hit.index]));
    const hiddenByCategory = hits.length - visible.length;
    const exactHit = hits.find((hit) => hit.exact);
    const exactVisible = exactHit && visible.includes(exactHit);

    this.applyVisibility(visible, searching);
    this.filterContainer.querySelectorAll(".filter-button").forEach((button) => {
      this.updateButtonState(button, this.activeFilters.has(button.dataset.category));
    });

    this.renderStatus({ parsed, searching, visible, exactHit, exactVisible });
    this.renderNotice({ parsed, searching, visible, hits, hiddenByCategory, exactHit, exactVisible });

    this.clearButton.hidden = !searching && this.activeFilters.size === 0;
    this.writeUrl();
  }

  /** Show matching cards; while searching, put the best matches first. */
  applyVisibility(visible, searching) {
    const shown = new Set(visible.map((hit) => hit.index));
    this.items.forEach((item, i) => {
      item.wrapper.hidden = !shown.has(i);
    });

    const ordered = searching
      ? visible.map((hit) => this.items[hit.index])
      : this.items; // original (shuffled at build) order
    const key = searching ? ordered.map((item) => item.order).join(",") : "default";
    if (key === this.orderKey) return;
    this.orderKey = key;

    const fragment = document.createDocumentFragment();
    ordered.forEach((item) => fragment.appendChild(item.wrapper));
    if (searching) {
      // Keep the hidden ones in the grid, after the results, in their original order.
      this.items.forEach((item, i) => {
        if (!shown.has(i)) fragment.appendChild(item.wrapper);
      });
    }
    this.grid.appendChild(fragment);
  }

  renderStatus({ parsed, searching, visible, exactHit, exactVisible }) {
    const total = this.items.length;
    const n = visible.length;
    const inCats = this.activeFilters.size > 0 ? " in the selected categories" : "";
    let text;

    if (!searching) {
      text = this.activeFilters.size === 0 ? `${total} platforms` : `Showing ${n} of ${total} platforms`;
    } else if (exactVisible) {
      const others = n - 1;
      text = `✓ ${this.items[exactHit.index].name} is already in the directory`;
      if (others > 0) text += ` · ${others} other ${plural(others, "match", "matches")}`;
    } else if (n === 0) {
      text = `No platform matches “${parsed.raw}”${inCats}`;
    } else if (parsed.kind === "host" && !exactHit) {
      text = `No platform at ${parsed.host}${inCats} · ${n} with a similar name`;
    } else {
      text = `${n} ${plural(n, "platform matches", "platforms match")} “${parsed.raw}”${inCats}`;
    }
    this.status.textContent = text;
  }

  renderNotice({ parsed, searching, visible, hits, hiddenByCategory, exactHit, exactVisible }) {
    const actions = [];
    let title = "";
    let body = "";

    if (searching && hiddenByCategory > 0 && (visible.length === 0 || (exactHit && !exactVisible))) {
      // The visitor's filters hide what they searched for.
      title = exactHit
        ? `${this.items[exactHit.index].name} is in the directory, in another category.`
        : `${hiddenByCategory} ${plural(hiddenByCategory, "match is", "matches are")} hidden by your category filters.`;
      body = "";
      actions.push(button("Show all categories", "primary", () => this.showAllCategories()));
    } else if (searching && !exactHit) {
      const suggestLabel = parsed.kind === "host" ? `Suggest ${parsed.host}` : `Suggest “${truncate(parsed.raw, 40)}”`;
      if (hits.length === 0) {
        title = "It may not be in the directory yet.";
        body = "Check the spelling, or try its web address. If it’s a social platform built in Europe, tell us about it.";
        actions.push(button(suggestLabel, "primary", () => this.suggest(parsed)));
        actions.push(button("Clear search", "secondary", () => this.clearAll()));
      } else {
        title = "Not the one you’re looking for?";
        body = "It may not be in the directory yet. Tell us about it.";
        actions.push(button(suggestLabel, "secondary", () => this.suggest(parsed)));
      }
    }

    this.notice.hidden = !title;
    this.noticeTitle.textContent = title;
    this.noticeBody.textContent = body;
    this.noticeBody.hidden = !body;
    this.noticeActions.replaceChildren(...actions);
  }

  /** Open the "Suggest a platform" form with what the visitor searched for filled in. */
  suggest(parsed) {
    if (typeof window.loadForm !== "function") return;
    const prefill =
      parsed.kind === "host"
        ? { builder_website: this.Q.normalizeLink(parsed.raw) }
        : { builder_name: parsed.raw };
    window.loadForm("builder-promo", prefill);
  }

  writeUrl() {
    const qs = this.Q.writeState({ q: this.query, categories: Array.from(this.activeFilters) });
    if (qs === window.location.search) return;
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs}${window.location.hash}`);
  }
}

function plural(n, one, many) {
  return n === 1 ? one : many;
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** A notice action button. Labels may contain visitor input, so only textContent is used. */
function button(label, variant, onClick) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = label;
  el.className =
    variant === "primary"
      ? "inline-block px-lg py-sm bg-dark text-light hover:bg-darker transition-all duration-fast cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
      : "inline-block px-lg py-sm bg-light hover:bg-lighter text-dark transition-all duration-fast cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue";
  el.addEventListener("click", onClick);
  return el;
}

/**
 * Info tooltip toggle functionality
 */
function initInfoTooltip() {
  const trigger = document.getElementById("info-tooltip-trigger");
  const tooltip = document.getElementById("info-tooltip");

  if (!trigger || !tooltip) return;

  // Toggle tooltip on click
  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    tooltip.classList.toggle("hidden");
    trigger.setAttribute("aria-expanded", !tooltip.classList.contains("hidden"));
  });

  // Close tooltip when clicking outside
  document.addEventListener("click", (e) => {
    if (!tooltip.contains(e.target) && !trigger.contains(e.target)) {
      tooltip.classList.add("hidden");
      trigger.setAttribute("aria-expanded", "false");
    }
  });

  // Close on escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !tooltip.classList.contains("hidden")) {
      tooltip.classList.add("hidden");
      trigger.setAttribute("aria-expanded", "false");
      trigger.focus();
    }
  });
}

// Initialize when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    new DirectoryFilter();
    initInfoTooltip();
  });
} else {
  new DirectoryFilter();
  initInfoTooltip();
}
