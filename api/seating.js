// Vercel function behind seating.rebuild.net: POST { name } → matching name(s) + table.
// The guest list comes from the SEATING_TABLES env var (see lib/seating-lookup.js) and is
// never sent to the client whole. Never log the submitted name.

const {
	parseTables,
	findSeats,
} = require("../lib/seating-lookup.js");

let cached = { source: null, guests: null };

function loadGuests() {
	const source = process.env.SEATING_TABLES;
	if (!source) return null;
	if (cached.source !== source) {
		cached = { source, guests: parseTables(source) };
	}
	return cached.guests;
}

module.exports = (req, res) => {
	res.setHeader("Cache-Control", "no-store");
	res.setHeader("X-Robots-Tag", "noindex, nofollow");

	if (req.method !== "POST") {
		res.setHeader("Allow", "POST");
		return res
			.status(405)
			.json({ error: "Method not allowed" });
	}

	let guests;
	try {
		guests = loadGuests();
	} catch (err) {
		console.error(
			"seating: SEATING_TABLES is not valid",
			err.message
		);
		return res
			.status(500)
			.json({ error: "Seating list unavailable" });
	}
	if (!guests) {
		console.error("seating: SEATING_TABLES is not set");
		return res
			.status(500)
			.json({ error: "Seating list unavailable" });
	}

	const body =
		req.body && typeof req.body === "object"
			? req.body
			: {};
	const result = findSeats(body.name, guests);
	return res.status(200).json(result);
};
