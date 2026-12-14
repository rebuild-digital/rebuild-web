/**
 * Directory query logic: link normalising, text folding, search matching and ranking,
 * and URL state. No DOM access, so it runs in the browser (window.DirectoryQuery),
 * at build time (src/_data/builders.js) and in unit tests (tests/directory-query.test.mjs).
 */
(function (root) {
	// Letters that NFD does not split into base letter + accent.
	const FOLD = {
		ø: "o",
		æ: "ae",
		å: "a",
		ß: "ss",
		ł: "l",
		đ: "d",
		ð: "d",
		þ: "th",
		œ: "oe",
	};

	/** Lowercase, strip accents, fold ø/æ/ß…, turn punctuation into single spaces. */
	function normalize(text) {
		return String(text ?? "")
			.toLowerCase()
			.normalize("NFD")
			.replace(/[̀-ͯ]/g, "")
			.replace(/[øæåßłđðþœ]/g, (ch) => FOLD[ch])
			.replace(/['’`]/g, "")
			.replace(/[^a-z0-9]+/g, " ")
			.trim();
	}

	/**
	 * Turn a website value from the data into an absolute http(s) URL, or "" when it is not one.
	 * "lovoo.com" → "https://lovoo.com/"; an email address or garbage → "".
	 */
	function normalizeLink(raw) {
		let value = String(raw ?? "").trim();
		if (!value || /\s/.test(value)) return "";
		if (/^[^/]*@/.test(value.replace(/^https?:\/\//i, "")))
			return ""; // email, not a website
		if (!/^[a-z][a-z0-9+.-]*:/i.test(value))
			value = `https://${value.replace(/^\/+/, "")}`;
		try {
			const url = new URL(value);
			if (
				url.protocol !== "http:" &&
				url.protocol !== "https:"
			)
				return "";
			if (!url.hostname.includes(".")) return "";
			return url.href;
		} catch {
			return "";
		}
	}

	/** "https://www.Lovoo.com/en/" → "lovoo.com"; "" when the value is not a website. */
	function hostOf(raw) {
		const link = normalizeLink(raw);
		if (!link) return "";
		return new URL(link).hostname
			.toLowerCase()
			.replace(/^www\./, "");
	}

	// Something with a dot and a 2+ letter ending and no spaces, optionally with a scheme or path.
	const URLISH =
		/^(https?:\/\/)?[^\s/@]+\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i;

	/**
	 * Read what the visitor typed.
	 * kind "host": they pasted or typed a web address; host is its hostname.
	 * kind "words": free text; words are the folded search terms.
	 */
	function parseQuery(input) {
		const raw = String(input ?? "").trim();
		if (!raw)
			return {
				raw,
				kind: "empty",
				text: "",
				words: [],
				host: "",
			};
		if (URLISH.test(raw)) {
			const host = hostOf(raw);
			if (host) {
				// The name part of the host ("fooapp" in fooapp.io) also finds near matches by name.
				const label = normalize(
					host.split(".").slice(-2, -1)[0] || host
				);
				// nameText covers names that contain a dot themselves ("Bump.Social").
				return {
					raw,
					kind: "host",
					text: label,
					words: label.split(" "),
					host,
					nameText: normalize(raw),
				};
			}
		}
		const text = normalize(raw);
		if (!text)
			return {
				raw,
				kind: "empty",
				text: "",
				words: [],
				host: "",
			};
		return {
			raw,
			kind: "words",
			text,
			words: text.split(" "),
			host: "",
		};
	}

	/** Same site: equal hosts, or one is a subdomain of the other (app.foo.com vs foo.com). */
	function sameSite(a, b) {
		if (!a || !b) return false;
		return (
			a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)
		);
	}

	/**
	 * Prepare a platform for matching. Fields: name, host, description (raw strings).
	 * Pre-folding once keeps typing fast.
	 */
	function indexPlatform({ name, host, description }) {
		const nameN = normalize(name);
		return {
			name: nameN,
			nameCompact: nameN.replace(/ /g, ""),
			host: String(host || "").toLowerCase(),
			hostN: normalize(host),
			desc: ` ${normalize(description)}`,
		};
	}

	/**
	 * Score one indexed platform against a parsed query.
	 * Returns null when it does not match, otherwise { score, exact }.
	 * exact means "this is very likely the platform the visitor is checking for".
	 */
	function scorePlatform(p, query) {
		if (query.kind === "empty")
			return { score: 0, exact: false };

		if (query.kind === "host") {
			if (p.host === query.host)
				return { score: 100, exact: true };
			if (sameSite(p.host, query.host))
				return { score: 90, exact: true };
			if (query.nameText && p.name === query.nameText)
				return { score: 90, exact: true };
			// Not the same site, but likely the same platform under another address
			// (fooapp.io typed, FooApp listed at fooapp.com): shown as a near match.
			const label = query.text;
			if (!label) return null;
			if (
				p.name === label ||
				p.nameCompact === label.replace(/ /g, "")
			)
				return { score: 40, exact: false };
			if (p.hostN.split(" ")[0] === label)
				return { score: 35, exact: false };
			if (label.length >= 3 && p.name.startsWith(label))
				return { score: 30, exact: false };
			return null;
		}

		const { text, words } = query;
		const compact = text.replace(/ /g, "");
		if (p.name === text || p.nameCompact === compact)
			return { score: 100, exact: true };
		if (
			p.name.startsWith(text) ||
			p.nameCompact.startsWith(compact)
		)
			return { score: 80, exact: false };
		if (words.every((w) => p.name.includes(w)))
			return { score: 60, exact: false };
		if (words.every((w) => p.hostN.includes(w)))
			return { score: 50, exact: false };
		// Every word somewhere: name or host anywhere, description at a word start.
		const all = words.every(
			(w) =>
				p.name.includes(w) ||
				p.hostN.includes(w) ||
				p.desc.includes(` ${w}`)
		);
		return all ? { score: 10, exact: false } : null;
	}

	/**
	 * Search a list of indexed platforms. Returns matches as { index, score, exact },
	 * best first; equal scores keep the list's own order.
	 */
	function search(indexed, query) {
		const hits = [];
		indexed.forEach((p, index) => {
			const result = scorePlatform(p, query);
			if (result) hits.push({ index, ...result });
		});
		if (query.kind !== "empty")
			hits.sort(
				(a, b) => b.score - a.score || a.index - b.index
			);
		return hits;
	}

	/**
	 * Apply the category and country filters to search hits, and count what each
	 * filter option would show. Facets combine with AND; categories among themselves with OR.
	 *
	 * items: [{ categories: [], countries: [] }], indexed like the search hits.
	 * filters: { categories: Set|Array, country: string ("" = all) }.
	 * Returns { visible, categoryCounts, countryCounts, inAnyCountry, inAnyCategory }:
	 * - visible: the hits that pass every filter, in hit order;
	 * - categoryCounts: per category, hits passing the country filter that have it;
	 * - countryCounts: per country, hits passing the category filter from there.
	 * - inAnyCountry / inAnyCategory: totals for the "All countries" / "all categories" choice.
	 * So each count answers "how many would I see if I picked this?" given the other facet.
	 */
	function applyFilters(items, hits, filters) {
		const categories = new Set(filters.categories || []);
		const country = filters.country || "";
		const inCategories = (item) =>
			categories.size === 0 ||
			item.categories.some((c) => categories.has(c));
		const inCountry = (item) =>
			!country || item.countries.includes(country);

		const visible = [];
		let inAnyCountry = 0;
		let inAnyCategory = 0;
		const categoryCounts = new Map();
		const countryCounts = new Map();
		const bump = (map, key) =>
			map.set(key, (map.get(key) || 0) + 1);

		hits.forEach((hit) => {
			const item = items[hit.index];
			const catOk = inCategories(item);
			const countryOk = inCountry(item);
			if (catOk) inAnyCountry++;
			if (countryOk) inAnyCategory++;
			if (catOk && countryOk) visible.push(hit);
			if (countryOk)
				new Set(item.categories).forEach((c) =>
					bump(categoryCounts, c)
				);
			if (catOk)
				new Set(item.countries).forEach((c) =>
					bump(countryCounts, c)
				);
		});
		return {
			visible,
			categoryCounts,
			countryCounts,
			inAnyCountry,
			inAnyCategory,
		};
	}

	const SORT_MODES = ["shuffled", "az", "country"];
	const UNKNOWN_COUNTRY = "Unknown";
	const VIEW_MODES = ["cards", "list"];

	/** Compare names for A–Z: accents and case ignored; names with no letters or digits last. */
	function compareNames(a, b) {
		const na = normalize(a);
		const nb = normalize(b);
		if (!na !== !nb) return na ? -1 : 1;
		return (
			na.localeCompare(nb) ||
			String(a).localeCompare(String(b))
		);
	}

	/** Countries A–Z, "Unknown" last. */
	function compareCountries(a, b) {
		if (a === b) return 0;
		if (a === UNKNOWN_COUNTRY) return 1;
		if (b === UNKNOWN_COUNTRY) return -1;
		return a.localeCompare(b, "en", {
			sensitivity: "base",
		});
	}

	/**
	 * Order the visible platforms for display when no search is active
	 * (while searching, best match first wins).
	 *
	 * items: [{ name, countries }]; indices: the visible ones, in list (shuffled) order.
	 * mode: "shuffled" keeps list order; "az" sorts by name; "country" groups by country.
	 * country: the selected country filter, if any. A platform listed in several countries
	 * is grouped under the selected one, otherwise under its first.
	 * Returns groups: [{ label, indices }]; label is "" for the ungrouped modes.
	 */
	function arrange(items, indices, mode, country = "") {
		const byName = (a, b) =>
			compareNames(items[a].name, items[b].name) || a - b;
		if (mode === "az")
			return [
				{ label: "", indices: [...indices].sort(byName) },
			];
		if (mode !== "country")
			return [{ label: "", indices: [...indices] }];

		const groups = new Map();
		indices.forEach((i) => {
			const countries = items[i].countries || [];
			const key =
				country && countries.includes(country)
					? country
					: countries[0] || UNKNOWN_COUNTRY;
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key).push(i);
		});
		return [...groups.keys()]
			.sort(compareCountries)
			.map((label) => ({
				label,
				indices: groups.get(label).sort(byName),
			}));
	}

	/** Filter state from a query string: ?q=…&country=Denmark&category=A,B */
	function readState(searchString) {
		const params = new URLSearchParams(searchString || "");
		const list = (key) =>
			(params.get(key) || "")
				.split(",")
				.map((v) => v.trim())
				.filter(Boolean);
		return {
			q: (params.get("q") || "").slice(0, 200),
			country: (params.get("country") || "")
				.trim()
				.slice(0, 100),
			categories: list("category"),
			sort: SORT_MODES.includes(params.get("sort"))
				? params.get("sort")
				: "shuffled",
			// "" when the URL doesn't say, so a saved preference can apply.
			view: VIEW_MODES.includes(params.get("view"))
				? params.get("view")
				: "",
		};
	}

	/** Query string for a filter state; empty values are left out. Returns "" or "?…". */
	function writeState(state) {
		const params = new URLSearchParams();
		if (state.q && state.q.trim())
			params.set("q", state.q.trim());
		if (state.country) params.set("country", state.country);
		if (state.categories && state.categories.length)
			params.set("category", state.categories.join(","));
		if (state.sort && state.sort !== "shuffled")
			params.set("sort", state.sort);
		if (VIEW_MODES.includes(state.view))
			params.set("view", state.view);
		const out = params.toString().replace(/%2C/g, ",");
		return out ? `?${out}` : "";
	}

	const api = {
		normalize,
		normalizeLink,
		hostOf,
		parseQuery,
		sameSite,
		indexPlatform,
		scorePlatform,
		search,
		applyFilters,
		compareNames,
		compareCountries,
		arrange,
		readState,
		writeState,
	};

	if (typeof module !== "undefined" && module.exports)
		module.exports = api;
	else root.DirectoryQuery = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
