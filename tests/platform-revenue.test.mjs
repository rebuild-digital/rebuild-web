// /data page revenue model tests. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { buildRevenueTable, formatEur, formatPercent } = require("../lib/platform-revenue.js");
const data = require("../src/_data/platformRevenue.json");

test("totals match the source sheet", () => {
	const t = buildRevenueTable(data);
	assert.equal(t.total["2024"], 62.284);
	assert.equal(t.total["2025"], 70.153);
	// The sheet says 87.14; its 2026 EUR cells are rounded, so they add to 87.24
	assert.equal(t.total["2026"], 87.241);
	assert.equal(t.european["2026"] + t.nonEuropean["2026"], t.total["2026"]);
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
	const bad = (platform) => ({ years: ["2026"], groups: [{ name: "G", platforms: [platform] }] });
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
