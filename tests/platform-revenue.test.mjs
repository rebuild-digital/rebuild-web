// /data page revenue model tests. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { buildRevenueTable, formatEur, formatPercent } = require("../lib/platform-revenue.js");
const data = require("../src/_data/platformRevenue.json");

test("totals are the sheet's own TOTAL row", () => {
	const t = buildRevenueTable(data);
	assert.deepEqual(t.total, { 2024: 62.28, 2025: 70.15, 2026: 87.14 });
	assert.equal(formatEur(t.total["2026"]), "€87.1b");
	assert.equal(Math.round(t.growth), 24);
	for (const y of t.years) {
		assert.equal(Math.round((t.european[y] + t.nonEuropean[y]) * 1000) / 1000, t.total[y]);
	}
});

test("group subtotals add up to the sheet total", () => {
	const t = buildRevenueTable(data);
	for (const y of t.years) {
		const groups = t.groups.reduce((acc, g) => acc + g.subtotal[y], 0);
		assert.equal(Math.round(groups * 1000) / 1000, t.total[y]);
	}
	// Smaller groups stay the exact sum of their rows
	const marketplaces = t.groups.find((g) => g.name === "Marketplaces");
	assert.equal(marketplaces.subtotal["2026"], 3.157);
	assert.equal(formatEur(t.groups[0].subtotal["2026"]), "€82.8b");
	// No local platform has a 2025 figure: a dash, not €0m
	assert.equal(t.groups.find((g) => g.name === "Local").subtotal["2025"], null);
});

test("platforms are sorted by latest revenue, missing figures last", () => {
	const sharing = buildRevenueTable(data).groups[0].platforms.map((p) => p.name);
	assert.deepEqual(sharing.slice(0, 3), ["Meta", "YouTube", "TikTok"]);
	assert.equal(sharing.at(-1), "Telegram");
});

test("leader and European share come from the latest year", () => {
	const t = buildRevenueTable(data);
	assert.equal(t.leader.name, "Meta");
	assert.equal(formatPercent(t.leader.share), "60%");
	assert.equal(formatPercent(t.europeanShare), "3.7%");
});

test("bad data fails loudly", () => {
	const bad = (platform) => ({
		years: ["2026"],
		totals: { 2026: 1 },
		groups: [{ name: "G", platforms: [platform] }],
	});
	assert.throws(
		() => buildRevenueTable({ years: ["2026"], groups: [] }),
		/sheet's total for 2026/,
	);
	assert.throws(() => buildRevenueTable(bad({ name: "A", origin: "Mars", eur: { 2026: 1 } })), /origin/);
	assert.throws(() => buildRevenueTable(bad({ name: "A", origin: "US", eur: { 2026: "1" } })), /number or null/);
	assert.throws(() => buildRevenueTable(bad({ name: "A", origin: "US", eur: { 2026: 1 }, usd: 1 })), /unknown field/);
});

test("formats", () => {
	assert.equal(formatEur(52), "€52.0b");
	assert.equal(formatEur(0.907), "€907m");
	assert.equal(formatEur(0.009), "€9m");
	assert.equal(formatEur(null), "—");
	assert.equal(formatPercent(0.01), "<0.1%");
});
