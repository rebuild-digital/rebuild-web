// Directory search logic tests. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Q = require("../src/scripts/directory-query.js");

const PLATFORMS = [
	{
		name: "Mastodon",
		host: "joinmastodon.org",
		description: "Decentralised microblogging.",
	},
	{
		name: "Ørth",
		host: "orth.example",
		description: "A place for gardeners.",
	},
	{
		name: "Tête-à-Tête",
		host: "tete.example",
		description: "Dating, slowly.",
	},
	{
		name: "Lovoo",
		host: "lovoo.com",
		description: "Meet people nearby.",
	},
	{
		name: "Masterclass Hub",
		host: "mhub.example",
		description: "Learn from masters.",
	},
	{
		name: "Bump.Social",
		host: "bump.example",
		description: "Friends nearby.",
	},
	{
		name: "Gardenly",
		host: "app.gardenly.eu",
		description: "Swap seeds with neighbours.",
	},
].map((p) => ({ ...p, idx: Q.indexPlatform(p) }));
const INDEXED = PLATFORMS.map((p) => p.idx);
const names = (q) =>
	Q.search(INDEXED, Q.parseQuery(q)).map(
		(h) => PLATFORMS[h.index].name
	);
const first = (q) => Q.search(INDEXED, Q.parseQuery(q))[0];

test("normalize folds case, accents and Nordic letters", () => {
	assert.equal(Q.normalize("  ØRTH "), "orth");
	assert.equal(Q.normalize("Tête-à-Tête"), "tete a tete");
	assert.equal(Q.normalize("Label Emmaüs"), "label emmaus");
	assert.equal(Q.normalize(null), "");
});

test("normalizeLink adds a missing scheme and rejects non-websites", () => {
	assert.equal(
		Q.normalizeLink("lovoo.com"),
		"https://lovoo.com/"
	);
	assert.equal(
		Q.normalizeLink(" https://www.flashes.blue "),
		"https://www.flashes.blue/"
	);
	assert.equal(
		Q.normalizeLink("http://example.org/a?b=1"),
		"http://example.org/a?b=1"
	);
	assert.equal(Q.normalizeLink("joris@breeze.social"), "");
	assert.equal(
		Q.normalizeLink("mailto:joris@breeze.social"),
		""
	);
	assert.equal(Q.normalizeLink("not a url"), "");
	assert.equal(Q.normalizeLink("localhost"), "");
	assert.equal(Q.normalizeLink(""), "");
	assert.equal(Q.normalizeLink("javascript:alert(1)"), "");
});

test("hostOf strips www and lowercases", () => {
	assert.equal(
		Q.hostOf("https://www.Lovoo.com/en/"),
		"lovoo.com"
	);
	assert.equal(
		Q.hostOf("togethervideoapp.com"),
		"togethervideoapp.com"
	);
	assert.equal(Q.hostOf("joris@breeze.social"), "");
});

test("parseQuery tells a web address from words", () => {
	assert.equal(Q.parseQuery("").kind, "empty");
	assert.equal(Q.parseQuery("   ").kind, "empty");
	assert.equal(Q.parseQuery("!!").kind, "empty");
	assert.equal(Q.parseQuery("mastodon").kind, "words");
	assert.equal(Q.parseQuery("social media").kind, "words");
	const url = Q.parseQuery("https://www.lovoo.com/en/");
	assert.equal(url.kind, "host");
	assert.equal(url.host, "lovoo.com");
	assert.equal(Q.parseQuery("lovoo.com").host, "lovoo.com");
});

test("finds names typed without accents", () => {
	assert.deepEqual(names("orth"), ["Ørth"]);
	assert.deepEqual(names("tete a tete"), ["Tête-à-Tête"]);
	assert.equal(first("tete-a-tete").exact, true);
});

test("an exact name ranks first and is marked exact", () => {
	const hits = Q.search(INDEXED, Q.parseQuery("mastodon"));
	assert.equal(PLATFORMS[hits[0].index].name, "Mastodon");
	assert.equal(hits[0].exact, true);
});

test("prefix matches beat description matches", () => {
	// "mast" is a prefix of Mastodon and Masterclass; "masters" sits in a description.
	assert.deepEqual(names("mast"), [
		"Mastodon",
		"Masterclass Hub",
	]);
	assert.deepEqual(names("masters"), ["Masterclass Hub"]);
	assert.equal(first("mast").exact, false);
});

test("description words match from the start of a word only", () => {
	assert.deepEqual(names("neighbours"), ["Gardenly"]);
	assert.deepEqual(names("eighbours"), []);
	assert.deepEqual(names("nearby friends"), [
		"Bump.Social",
	]);
});

test("a pasted URL finds the platform by its host", () => {
	const hit = first("https://www.lovoo.com/en/");
	assert.equal(PLATFORMS[hit.index].name, "Lovoo");
	assert.equal(hit.exact, true);
	// Subdomains of the same site count as the same platform.
	assert.equal(
		PLATFORMS[first("gardenly.eu").index].name,
		"Gardenly"
	);
	assert.equal(first("gardenly.eu").exact, true);
});

test("a URL on another ending is a near match, not exact", () => {
	const hit = first("lovoo.de");
	assert.equal(PLATFORMS[hit.index].name, "Lovoo");
	assert.equal(hit.exact, false);
});

test("a name that contains a dot still matches exactly", () => {
	const hit = first("Bump.Social");
	assert.equal(PLATFORMS[hit.index].name, "Bump.Social");
	assert.equal(hit.exact, true);
});

test("an unknown platform returns nothing", () => {
	assert.deepEqual(names("fooapp"), []);
	assert.deepEqual(names("fooapp.io"), []);
});

test("an empty query keeps every platform in list order", () => {
	assert.deepEqual(
		Q.search(INDEXED, Q.parseQuery("")).map((h) => h.index),
		PLATFORMS.map((_, i) => i)
	);
});

test("URL state round-trips search, country, categories and sort", () => {
	const state = {
		q: "tête à tête",
		country: "United Kingdom",
		categories: ["Dating", "Social marketplace"],
		sort: "country",
		view: "list",
	};
	const qs = Q.writeState(state);
	assert.match(qs, /category=Dating,Social\+marketplace/);
	assert.match(qs, /country=United\+Kingdom/);
	assert.match(qs, /sort=country/);
	assert.match(qs, /view=list/);
	assert.deepEqual(Q.readState(qs), state);
	assert.equal(
		Q.writeState({ q: "  ", country: "", categories: [] }),
		""
	);
	assert.deepEqual(Q.readState(""), {
		q: "",
		country: "",
		categories: [],
		sort: "shuffled",
		view: "",
	});
	// The default sort stays out of the URL; unknown values fall back to it.
	assert.equal(
		Q.writeState({ q: "", sort: "shuffled" }),
		""
	);
	assert.equal(Q.readState("?sort=bogus").sort, "shuffled");
	// The caller leaves out the device's default view; an unknown view is ignored
	// (so a saved preference or the device default can still apply).
	assert.equal(Q.writeState({ q: "", view: "" }), "");
	assert.equal(
		Q.writeState({ q: "", view: "cards" }),
		"?view=cards"
	);
	assert.equal(Q.readState("?view=cards").view, "cards");
	assert.equal(Q.readState("?view=grid").view, "");
});

const ITEMS = [
	{ categories: ["Dating"], countries: ["Denmark"] },
	{
		categories: ["Dating", "Events"],
		countries: ["Germany"],
	},
	{ categories: ["Events"], countries: ["Denmark"] },
	{
		categories: ["Community"],
		countries: ["Denmark", "Sweden"],
	},
	{ categories: ["Community"], countries: ["Germany"] },
];
const ALL = ITEMS.map((_, index) => ({ index }));
const counts = (map) => Object.fromEntries([...map].sort());
const shown = (r) => r.visible.map((h) => h.index);

test("applyFilters with no filters shows everything and counts it all", () => {
	const r = Q.applyFilters(ITEMS, ALL, {
		categories: [],
		country: "",
	});
	assert.deepEqual(shown(r), [0, 1, 2, 3, 4]);
	assert.deepEqual(counts(r.categoryCounts), {
		Community: 2,
		Dating: 2,
		Events: 2,
	});
	assert.deepEqual(counts(r.countryCounts), {
		Denmark: 3,
		Germany: 2,
		Sweden: 1,
	});
});

test("country AND categories; categories OR among themselves", () => {
	const r = Q.applyFilters(ITEMS, ALL, {
		categories: ["Dating", "Events"],
		country: "Denmark",
	});
	assert.deepEqual(shown(r), [0, 2]);
});

test("each facet's counts reflect the other facet, not itself", () => {
	const r = Q.applyFilters(ITEMS, ALL, {
		categories: ["Dating"],
		country: "Denmark",
	});
	// Category counts: within Denmark, regardless of the Dating selection.
	assert.deepEqual(counts(r.categoryCounts), {
		Community: 1,
		Dating: 1,
		Events: 1,
	});
	// Country counts: within Dating, regardless of the Denmark selection.
	assert.deepEqual(counts(r.countryCounts), {
		Denmark: 1,
		Germany: 1,
	});
	assert.equal(r.inAnyCountry, 2); // Dating, any country
	assert.equal(r.inAnyCategory, 3); // Denmark, any category
});

test("a platform in two countries counts once in each", () => {
	const r = Q.applyFilters(ITEMS, ALL, {
		categories: [],
		country: "Sweden",
	});
	assert.deepEqual(shown(r), [3]);
	assert.equal(r.countryCounts.get("Denmark"), 3);
	assert.equal(r.countryCounts.get("Sweden"), 1);
});

test("applyFilters keeps the search ranking order and only counts hits", () => {
	const hits = [{ index: 4 }, { index: 1 }, { index: 0 }];
	const r = Q.applyFilters(ITEMS, hits, {
		categories: [],
		country: "Germany",
	});
	assert.deepEqual(shown(r), [4, 1]);
	assert.deepEqual(counts(r.countryCounts), {
		Denmark: 1,
		Germany: 2,
	});
});

const SORTABLE = [
	{ name: "zebra", countries: ["Denmark"] },
	{ name: "Ørth", countries: ["Germany"] },
	{ name: "Älska", countries: ["Sweden", "Denmark"] },
	{ name: "ᑕ¥βєяรקค¢є", countries: ["Unknown"] },
	{ name: "bump", countries: ["Austria"] },
	{ name: "Apple", countries: [] },
];
const SORT_ALL = SORTABLE.map((_, i) => i);
const labelled = (groups) =>
	groups.map((g) => [
		g.label,
		g.indices.map((i) => SORTABLE[i].name),
	]);

test("shuffled keeps list order", () => {
	assert.deepEqual(
		Q.arrange(SORTABLE, [3, 0, 2], "shuffled"),
		[{ label: "", indices: [3, 0, 2] }]
	);
});

test("A–Z ignores case and accents, puts names without letters last", () => {
	assert.deepEqual(
		labelled(Q.arrange(SORTABLE, SORT_ALL, "az")),
		[
			[
				"",
				[
					"Älska",
					"Apple",
					"bump",
					"Ørth",
					"zebra",
					"ᑕ¥βєяรקค¢є",
				],
			],
		]
	);
});

test("by country: groups A–Z, Unknown last, names A–Z inside", () => {
	assert.deepEqual(
		labelled(Q.arrange(SORTABLE, SORT_ALL, "country")),
		[
			["Austria", ["bump"]],
			["Denmark", ["zebra"]],
			["Germany", ["Ørth"]],
			["Sweden", ["Älska"]],
			["Unknown", ["Apple", "ᑕ¥βєяรקค¢є"]],
		]
	);
});

test("by country with a country selected groups multi-country platforms under it", () => {
	assert.deepEqual(
		labelled(
			Q.arrange(SORTABLE, [0, 2], "country", "Denmark")
		),
		[["Denmark", ["Älska", "zebra"]]]
	);
});
