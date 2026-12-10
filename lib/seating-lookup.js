// Name → table lookup for the Rebuild 3 Sunday dinner (seating.rebuild.net).
//
// The guest list is not in git (the repo is public). It reaches the server as
// the SEATING_TABLES env var: JSON of { "<table number>": ["Full Name", ...] }.
// Only the matching name(s) and table number ever leave the server.

const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 80;
// More matches than this → ask for a fuller name instead of listing people.
const MAX_RESULTS = 4;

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

/** Lowercase, strip accents, fold ø/æ/ß…, turn hyphens and punctuation into spaces. */
function normalize(text) {
	return String(text)
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[øæåßłđðþœ]/g, (ch) => FOLD[ch])
		.replace(/['’`]/g, "")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

/** Parse the SEATING_TABLES JSON into a flat, search-ready guest list. Throws on bad input. */
function parseTables(json) {
	const data =
		typeof json === "string" ? JSON.parse(json) : json;
	if (
		!data ||
		typeof data !== "object" ||
		Array.isArray(data)
	) {
		throw new Error(
			"Seating data must be an object of table number → names"
		);
	}
	const guests = [];
	for (const [table, names] of Object.entries(data)) {
		if (!Array.isArray(names))
			throw new Error(
				`Table ${table} must list names in an array`
			);
		for (const name of names) {
			const display = String(name).trim();
			if (!display) continue;
			const tokens = normalize(display).split(" ");
			guests.push({
				name: display,
				table: String(table),
				tokens,
				joined: tokens.join(""),
			});
		}
	}
	return guests;
}

/**
 * Every word typed must start one of the guest's name words
 * ("hans schodel" → "Hans Christoph Schödel"). A query typed without spaces
 * also matches the start of the name run together ("oscarbjorn").
 */
function matches(guest, queryTokens, queryJoined) {
	const used = new Set();
	const allWordsHit = queryTokens.every((q) => {
		const i = guest.tokens.findIndex(
			(t, idx) => !used.has(idx) && t.startsWith(q)
		);
		if (i === -1) return false;
		used.add(i);
		return true;
	});
	return (
		allWordsHit || guest.joined.startsWith(queryJoined)
	);
}

/**
 * Returns one of:
 *   { status: "invalid" }                          query too short/long
 *   { status: "none" }                             nobody matched
 *   { status: "many" }                             too many matches; type more of the name
 *   { status: "found", matches: [{ name, table }] }
 */
function findSeats(query, guests) {
	const raw = String(query ?? "").trim();
	if (raw.length > MAX_QUERY_LENGTH)
		return { status: "invalid" };
	const normalized = normalize(raw);
	if (
		normalized.replace(/ /g, "").length < MIN_QUERY_LENGTH
	)
		return { status: "invalid" };

	const queryTokens = normalized.split(" ");
	const queryJoined = queryTokens.join("");
	let hits = guests.filter((g) =>
		matches(g, queryTokens, queryJoined)
	);

	// An exact full-name hit wins over people whose names merely start the same way.
	const exact = hits.filter(
		(g) => g.tokens.join(" ") === normalized
	);
	if (exact.length) hits = exact;

	if (hits.length === 0) return { status: "none" };
	if (hits.length > MAX_RESULTS) return { status: "many" };
	return {
		status: "found",
		matches: hits.map(({ name, table }) => ({
			name,
			table,
		})),
	};
}

module.exports = {
	normalize,
	parseTables,
	findSeats,
	MAX_RESULTS,
	MAX_QUERY_LENGTH,
};
