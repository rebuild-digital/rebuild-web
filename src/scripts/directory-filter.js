/**
 * Directory page: search and category filters.
 * The matching and ranking rules live in directory-query.js (window.DirectoryQuery);
 * this file only reads the page, wires the controls and shows/hides/reorders cards.
 * The list view is pure CSS (#directory-results[data-view="list"] in main.css).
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

const UNKNOWN_COUNTRY = "Unknown";

const VIEW_STORAGE_KEY = "directory-view";

class DirectoryFilter {
  constructor() {
    this.Q = window.DirectoryQuery;
    this.grid = document.querySelector(".builders-masonry");
    this.filterContainer = document.getElementById("category-filters");
    this.searchWrap = document.getElementById("directory-search-wrap");
    this.searchInput = document.getElementById("directory-search");
    this.countryWrap = document.getElementById("directory-country-wrap");
    this.countrySelect = document.getElementById("directory-country");
    this.sortWrap = document.getElementById("directory-sort-wrap");
    this.sortSelect = document.getElementById("directory-sort");
    this.sortHint = document.getElementById("directory-sort-hint");
    this.groupsContainer = document.getElementById("directory-groups");
    this.results = document.getElementById("directory-results");
    this.viewToggle = document.getElementById("directory-view");
    this.categoryLabel = document.getElementById("category-filters-label");
    this.categoryWrap = document.getElementById("category-filters-wrapper");
    this.categoryToggle = document.getElementById("category-toggle");
    this.categoryToggleCount = document.getElementById("category-toggle-count");
    this.categoryToggleIcon = document.getElementById("category-toggle-icon");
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
        categories: splitList(row.dataset.categories, ","),
        countries: splitList(row.dataset.countries, "|"),
        index: this.Q ? this.Q.indexPlatform({ name, host, description }) : null,
      };
    });
    this.indexed = this.items.map((item) => item.index);

    this.query = "";
    this.country = "";
    this.sort = "shuffled";
    this.view = "cards";
    this.activeFilters = new Set();
    this.orderKey = "";
    this.searchTimer = null;

    this.init();
  }

  init() {
    if (!this.Q || !this.grid || !this.filterContainer || !this.countrySelect || !this.sortSelect || this.items.length === 0)
      return;

    this.categories = this.collectCategories();
    this.countries = this.collectCountries();

    // Restore a shared or bookmarked view (?q=…&country=…&category=…&sort=…).
    const state = this.Q.readState(window.location.search);
    this.query = state.q;
    this.sort = state.sort;
    this.view = state.view || readStoredView() || "cards";
    if (this.countries.includes(state.country)) this.country = state.country;
    state.categories.filter((c) => this.categories.includes(c)).forEach((c) => this.activeFilters.add(c));

    this.renderFilters();
    this.renderCountryOptions();
    this.initSearch();

    this.countrySelect.addEventListener("change", () => {
      this.country = this.countrySelect.value;
      this.render();
    });
    this.sortSelect.value = this.sort;
    this.sortSelect.addEventListener("change", () => {
      this.sort = this.sortSelect.value;
      this.render();
    });
    this.clearButton.addEventListener("click", () => this.clearAll());
    this.initViewToggle();
    this.initCategoryToggle();

    this.searchWrap.hidden = false;
    this.countryWrap.hidden = false;
    this.sortWrap.hidden = false;
    this.statusBar.hidden = false;
    this.render();
  }

  // ---------------------------------------------------------------- view and category fold

  initViewToggle() {
    if (!this.viewToggle || !this.results) return;
    this.viewToggle.querySelectorAll("button[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => this.setView(btn.dataset.view));
    });
    this.setView(this.view, { remember: false });
  }

  /** Cards or list. A choice made here is remembered for the next visit. */
  setView(view, { remember = true } = {}) {
    this.view = view === "list" ? "list" : "cards";
    this.results.dataset.view = this.view;
    this.viewToggle.querySelectorAll("button[data-view]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.view === this.view));
    });
    if (remember) {
      storeView(this.view);
      this.writeUrl();
    }
  }

  /** Phones: the chips start folded behind a "Categories" button. */
  initCategoryToggle() {
    if (!this.categoryToggle || !this.categoryWrap) return;
    this.categoryToggle.hidden = false;
    if (this.categoryLabel) this.categoryLabel.dataset.folded = "";
    this.setCategoriesOpen(false);
    this.categoryToggle.addEventListener("click", () => {
      this.setCategoriesOpen(this.categoryToggle.getAttribute("aria-expanded") !== "true");
    });
  }

  setCategoriesOpen(open) {
    this.categoryToggle.setAttribute("aria-expanded", String(open));
    this.categoryToggleIcon.textContent = open ? "−" : "+";
    if (open) delete this.categoryWrap.dataset.collapsed;
    else this.categoryWrap.dataset.collapsed = "";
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

  /** Unique countries A–Z (accent-aware), "Unknown" last. */
  collectCountries() {
    const found = new Set(this.items.flatMap((item) => item.countries));
    return Array.from(found).sort((a, b) => {
      if (a === UNKNOWN_COUNTRY) return 1;
      if (b === UNKNOWN_COUNTRY) return -1;
      return a.localeCompare(b, "en", { sensitivity: "base" });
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
    this.clearFilters();
    this.searchInput.focus();
  }

  /** Drop country and category filters, keep the search. */
  clearFilters() {
    this.country = "";
    this.activeFilters.clear();
    this.render();
  }

  hasFilters() {
    return Boolean(this.country) || this.activeFilters.size > 0;
  }

  // ---------------------------------------------------------------- country select

  renderCountryOptions() {
    const all = document.createElement("option");
    all.value = "";
    this.countrySelect.appendChild(all);
    this.countries.forEach((country) => {
      const option = document.createElement("option");
      option.value = country;
      this.countrySelect.appendChild(option);
    });
  }

  /** Update option labels with counts; options keep their place so the list doesn't jump. */
  updateCountryOptions(countryCounts, inAnyCountry) {
    Array.from(this.countrySelect.options).forEach((option) => {
      const count = option.value ? countryCounts.get(option.value) || 0 : inAnyCountry;
      option.textContent = `${option.value || "All countries"} (${count})`;
    });
    this.countrySelect.value = this.country;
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

    const countSpan = document.createElement("span");
    countSpan.className = "filter-count";
    button.appendChild(countSpan);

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

  updateButtonState(button, isActive, count) {
    const xIcon = button.querySelector(".filter-x");
    const classes = ["filter-button"];
    if (isActive) classes.push(button.dataset.bgColor, button.dataset.textColor);
    else if (count === 0) classes.push("filter-button-empty"); // dimmed, still clickable
    button.className = classes.join(" ");
    button.setAttribute("aria-pressed", String(isActive));
    button.querySelector(".filter-count").textContent = String(count);
    if (xIcon) xIcon.classList.toggle("hidden", !isActive);
  }

  // ---------------------------------------------------------------- rendering

  render() {
    const parsed = this.Q.parseQuery(this.query);
    const searching = parsed.kind !== "empty";

    // Search everything first, then filter, so we can tell the visitor about matches
    // that the country or category filters are hiding.
    const hits = this.Q.search(this.indexed, parsed);
    const { visible, categoryCounts, countryCounts, inAnyCountry } = this.Q.applyFilters(this.items, hits, {
      categories: this.activeFilters,
      country: this.country,
    });
    const hiddenByFilters = hits.length - visible.length;
    const exactHit = hits.find((hit) => hit.exact);
    const exactVisible = exactHit && visible.includes(exactHit);

    this.applyVisibility(visible, searching);
    this.sortHint.hidden = !searching || this.sort === "shuffled";
    this.filterContainer.querySelectorAll(".filter-button").forEach((button) => {
      const category = button.dataset.category;
      this.updateButtonState(button, this.activeFilters.has(category), categoryCounts.get(category) || 0);
    });
    this.updateCountryOptions(countryCounts, inAnyCountry);
    if (this.categoryToggleCount) {
      const n = this.activeFilters.size;
      this.categoryToggleCount.textContent = n ? `· ${n} selected` : "";
    }

    this.renderStatus({ parsed, searching, visible, exactHit, exactVisible });
    this.renderNotice({ parsed, searching, visible, hits, hiddenByFilters, exactHit, exactVisible });

    this.clearButton.hidden = !searching && !this.hasFilters();
    this.writeUrl();
  }

  /**
   * Show matching cards in order: best match first while searching, otherwise by the
   * chosen sort. "By country" moves the cards into one grid per country, under a heading.
   */
  applyVisibility(visible, searching) {
    const shown = new Set(visible.map((hit) => hit.index));
    this.items.forEach((item, i) => {
      item.wrapper.hidden = !shown.has(i);
    });

    const indices = visible.map((hit) => hit.index);
    const groups = searching
      ? [{ label: "", indices }]
      : this.Q.arrange(this.items, indices, this.sort, this.country);
    const key = JSON.stringify(groups);
    if (key === this.orderKey) return;
    this.orderKey = key;

    const grouped = groups.some((group) => group.label);
    const sections = document.createDocumentFragment();
    const mainGrid = document.createDocumentFragment();

    groups.forEach((group) => {
      const target = grouped ? this.createGroup(group.label, group.indices.length, sections) : mainGrid;
      group.indices.forEach((i) => target.appendChild(this.items[i].wrapper));
    });
    // Hidden cards stay in the main grid, in their original order.
    this.items.forEach((item, i) => {
      if (!shown.has(i)) mainGrid.appendChild(item.wrapper);
    });

    this.grid.appendChild(mainGrid);
    this.groupsContainer.replaceChildren(sections);
  }

  /** A heading plus its own masonry grid; returns the grid to fill. */
  createGroup(label, count, parent) {
    const section = document.createElement("section");
    section.className = "directory-group mt-xl first:mt-0";

    const heading = document.createElement("h2");
    heading.className = "text-2xl lg:text-3xl font-normal text-dark mb-md";
    heading.textContent = label === UNKNOWN_COUNTRY ? "Unknown country" : label;
    const countSpan = document.createElement("span");
    countSpan.className = "text-lg text-darker ml-sm";
    countSpan.textContent = String(count);
    heading.appendChild(countSpan);

    const grid = document.createElement("div");
    grid.className = this.grid.className;
    grid.style.columnGap = this.grid.style.columnGap;

    section.append(heading, grid);
    parent.appendChild(section);
    return grid;
  }

  /** " in Denmark · Dating, Events", " · 5 categories", or "". */
  filterPhrase() {
    let phrase = "";
    if (this.country) phrase += this.country === UNKNOWN_COUNTRY ? " with no known country" : ` in ${this.country}`;
    const categories = Array.from(this.activeFilters);
    if (categories.length > 3) phrase += ` · ${categories.length} categories`;
    else if (categories.length > 0) phrase += ` · ${categories.join(", ")}`;
    return phrase;
  }

  renderStatus({ parsed, searching, visible, exactHit, exactVisible }) {
    const total = this.items.length;
    const n = visible.length;
    const where = this.filterPhrase();
    let text;

    if (!searching) {
      text = this.hasFilters() ? `Showing ${n} of ${total} platforms${where}` : `${total} platforms`;
    } else if (exactVisible) {
      const others = n - 1;
      text = `✓ ${this.items[exactHit.index].name} is already in the directory`;
      if (others > 0) text += ` · ${others} other ${plural(others, "match", "matches")}${where}`;
    } else if (n === 0) {
      text = `No platform matches “${parsed.raw}”${where}`;
    } else if (parsed.kind === "host" && !exactHit) {
      text = `No platform at ${parsed.host}${where} · ${n} with a similar name`;
    } else {
      text = `${n} ${plural(n, "platform matches", "platforms match")} “${parsed.raw}”${where}`;
    }
    this.status.textContent = text;
  }

  renderNotice({ parsed, searching, visible, hits, hiddenByFilters, exactHit, exactVisible }) {
    const actions = [];
    let title = "";
    let body = "";

    if (searching && hiddenByFilters > 0 && (visible.length === 0 || (exactHit && !exactVisible))) {
      // The visitor's filters hide what they searched for.
      if (exactHit) {
        const item = this.items[exactHit.index];
        const where = [item.countries.join(", "), item.categories.join(", ")].filter(Boolean).join(" · ");
        title = `${item.name} is in the directory, outside your filters.`;
        body = where ? `It’s listed under ${where}.` : "";
      } else {
        title = `${hiddenByFilters} ${plural(hiddenByFilters, "match is", "matches are")} hidden by your filters.`;
      }
      actions.push(button("Clear filters", "primary", () => this.clearFilters()));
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
    } else if (!searching && visible.length === 0 && this.hasFilters()) {
      title = "No platforms match these filters.";
      actions.push(button("Clear filters", "primary", () => this.clearFilters()));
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
    const qs = this.Q.writeState({
      q: this.query,
      country: this.country,
      categories: Array.from(this.activeFilters),
      sort: this.sort,
      view: this.view,
    });
    if (qs === window.location.search) return;
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs}${window.location.hash}`);
  }
}

/** The visitor's saved Cards/List choice; storage can be unavailable (private mode, blocked). */
function readStoredView() {
  try {
    const view = window.localStorage.getItem(VIEW_STORAGE_KEY);
    return view === "list" || view === "cards" ? view : "";
  } catch {
    return "";
  }
}

function storeView(view) {
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Not saved; the URL still carries the view.
  }
}

function splitList(value, separator) {
  return (value || "")
    .split(separator)
    .map((v) => v.trim())
    .filter(Boolean);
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
