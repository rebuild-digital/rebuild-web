/**
 * Turns hand-edited revenue figures (src/_data/platformRevenue.json) into
 * what the /data page shows: platforms sorted by latest revenue, subtotals per
 * group, totals, and the European and largest-company shares.
 *
 * All figures are European revenue in EUR billions; null means no figure.
 * The overall total per year is the sheet's own TOTAL row ("totals"), which
 * is summed from unrounded cells, so it can differ slightly from adding up
 * the rounded platform figures. Non-European revenue is that total minus the
 * European platforms, so the two always add up to the total shown. The same
 * rounding gap goes to each year's largest group subtotal (the group whose
 * rounded cells cause it), so the group subtotals add up to the total too.
 * Throws on unknown origins, missing years or non-numeric values, so a typo
 * fails the build instead of rendering a wrong total.
 * Lives outside src/ so it is never copied to the public site.
 */

const ORIGINS = ["Europe", "US", "China", "UAE"];
const KNOWN_KEYS = new Set(["name", "origin", "eur", "note", "source"]);

const isAmount = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

// Sums to the nearest million so float noise never reaches the page.
const sum = (values) =>
	Math.round(values.reduce((acc, v) => acc + (v ?? 0), 0) * 1000) / 1000;

// null when no platform has a figure that year, so the page shows a dash
function sumByYear(platforms, years) {
	return Object.fromEntries(
		years.map((y) => {
			const values = platforms.map((p) => p.eur[y]);
			return [y, values.every((v) => v == null) ? null : sum(values)];
		}),
	);
}

// Latest year first, then earlier years; platforms with no figure go last.
function byLatestRevenue(years) {
	const newestFirst = [...years].reverse();
	return (a, b) => {
		for (const y of newestFirst) {
			const diff = (b.eur[y] ?? -1) - (a.eur[y] ?? -1);
			if (diff !== 0) return diff;
		}
		return a.name.localeCompare(b.name);
	};
}

function parsePlatform(entry, years, where) {
	if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
		throw new Error(`${where} must be an object`);
	}
	for (const key of Object.keys(entry)) {
		if (!KNOWN_KEYS.has(key)) throw new Error(`${where} has an unknown field "${key}"`);
	}
	const { name, origin, eur, note, source } = entry;
	if (typeof name !== "string" || name.trim() === "") throw new Error(`${where} needs a name`);
	if (!ORIGINS.includes(origin)) {
		throw new Error(`${where} ("${name}") has origin "${String(origin)}"; use one of ${ORIGINS.join(", ")}`);
	}
	if (typeof eur !== "object" || eur === null) throw new Error(`${where} ("${name}") needs eur figures`);
	for (const y of years) {
		const v = eur[y];
		if (v !== null && !isAmount(v)) {
			throw new Error(`${where} ("${name}") has eur ${y} "${String(v)}"; use a number or null`);
		}
	}
	if (source !== undefined && !String(source).startsWith("https://")) {
		throw new Error(`${where} ("${name}") has a source that is not an https URL`);
	}
	return { name, origin, european: origin === "Europe", eur, note, source };
}

function buildRevenueTable(raw) {
	const { years, groups, totals } = raw ?? {};
	if (!Array.isArray(years) || years.length === 0) throw new Error("Revenue data needs years");
	if (!Array.isArray(groups)) throw new Error("Revenue data needs groups");
	for (const y of years) {
		if (!isAmount(totals?.[y])) {
			throw new Error(`Revenue data needs the sheet's total for ${y} in "totals"`);
		}
	}

	const latest = years[years.length - 1];
	const previous = years[years.length - 2];

	const parsedGroups = groups.map((group, g) => {
		const platforms = group.platforms.map((p, i) =>
			parsePlatform(p, years, `${group.name} platform ${i + 1}`),
		);
		return { name: group.name, platforms, subtotal: sumByYear(platforms, years) };
	});

	const all = parsedGroups.flatMap((g) => g.platforms);
	const total = Object.fromEntries(years.map((y) => [y, totals[y]]));

	for (const y of years) {
		const gap = Math.round((total[y] - sum(parsedGroups.map((g) => g.subtotal[y]))) * 1000) / 1000;
		if (gap === 0 || parsedGroups.length === 0) continue;
		const largest = parsedGroups.reduce((a, b) => (b.subtotal[y] > a.subtotal[y] ? b : a));
		largest.subtotal[y] = Math.round((largest.subtotal[y] + gap) * 1000) / 1000;
	}
	const european = sumByYear(all.filter((p) => p.european), years);
	const nonEuropean = Object.fromEntries(
		years.map((y) => [y, Math.round((total[y] - european[y]) * 1000) / 1000]),
	);
	const share = (value) => (total[latest] ? (value / total[latest]) * 100 : 0);

	for (const group of parsedGroups) {
		group.platforms.sort(byLatestRevenue(years));
		for (const p of group.platforms) p.share = p.eur[latest] == null ? null : share(p.eur[latest]);
	}

	const leader = [...all].sort(byLatestRevenue(years))[0];

	return {
		years,
		latest,
		previous,
		groups: parsedGroups,
		total,
		european,
		nonEuropean,
		europeanShare: share(european[latest]),
		leader: { name: leader.name, share: leader.share },
		growth: previous && total[previous] ? (total[latest] / total[previous] - 1) * 100 : null,
	};
}

/** €52.0b for a billion or more, €907m below; an em dash when there is no figure. */
function formatEur(value) {
	if (value === null || value === undefined) return "—";
	if (value >= 1) return `€${value.toFixed(1)}b`;
	return `€${Math.round(value * 1000)}m`;
}

/** One decimal under 10%, whole numbers above; "<0.1%" for tiny shares. */
function formatPercent(value) {
	if (value === null || value === undefined) return "—";
	if (value > 0 && value < 0.1) return "<0.1%";
	return `${value < 10 ? value.toFixed(1) : Math.round(value)}%`;
}

module.exports = { buildRevenueTable, formatEur, formatPercent };
