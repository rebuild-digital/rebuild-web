// Seating lookup (seating.rebuild.net) tests. Run with: npm test
// Uses made-up names: the real guest list is never committed (public repo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
	normalize,
	parseTables,
	findSeats,
} = require("../lib/seating-lookup.js");
const handler = require("../api/seating.js");

const TABLES = {
	1: ["Åsa Ørnbøl", "Jean-Luc Picard", "Mo"],
	2: ["Hans Christoph Schödel", "Martin Alpha"],
	3: ["Martin Beta", "Martin Gamma", "Leo Rinne"],
	4: [
		"Martin Delta",
		"Vidar Phoenix Leo Christiansen",
		"Anna Coen",
	],
	5: ["Anna Coen-Smith", "Martin Epsilon"],
};
const guests = parseTables(JSON.stringify(TABLES));

test("normalize folds case, accents and Nordic letters", () => {
	assert.equal(normalize("  Åsa ØRNBØL "), "asa ornbol");
	assert.equal(normalize("Schödel"), "schodel");
	assert.equal(normalize("Jean-Luc"), "jean luc");
	assert.equal(normalize("Grønbæk"), "gronbaek");
});

test("finds a full name typed without accents", () => {
	assert.deepEqual(findSeats("asa ornbol", guests), {
		status: "found",
		matches: [{ name: "Åsa Ørnbøl", table: "1" }],
	});
});

test("finds by first + last name when middle names are skipped", () => {
	const r = findSeats("hans schodel", guests);
	assert.deepEqual(r.matches, [
		{ name: "Hans Christoph Schödel", table: "2" },
	]);
});

test("hyphenated names match with or without the hyphen", () => {
	assert.equal(
		findSeats("Jean Luc Picard", guests).matches[0].table,
		"1"
	);
	assert.equal(
		findSeats("jean-luc", guests).matches[0].table,
		"1"
	);
	assert.equal(
		findSeats("jeanluc", guests).matches[0].table,
		"1"
	);
});

test("a shared first name lists the few people it matches", () => {
	const r = findSeats("leo", guests);
	assert.equal(r.status, "found");
	assert.deepEqual(r.matches.map((m) => m.name).sort(), [
		"Leo Rinne",
		"Vidar Phoenix Leo Christiansen",
	]);
});

test("too many matches asks for more of the name instead of listing people", () => {
	assert.deepEqual(findSeats("martin", guests), {
		status: "many",
	});
	assert.deepEqual(
		findSeats("martin gamma", guests).matches,
		[{ name: "Martin Gamma", table: "3" }]
	);
});

test("an exact full name beats longer names that start the same", () => {
	assert.deepEqual(findSeats("Anna Coen", guests).matches, [
		{ name: "Anna Coen", table: "4" },
	]);
});

test("unknown names and too-short or too-long input", () => {
	assert.deepEqual(findSeats("Nobody Here", guests), {
		status: "none",
	});
	assert.deepEqual(findSeats("a", guests), {
		status: "invalid",
	});
	assert.deepEqual(findSeats("  ", guests), {
		status: "invalid",
	});
	assert.deepEqual(findSeats(undefined, guests), {
		status: "invalid",
	});
	assert.deepEqual(findSeats("x".repeat(81), guests), {
		status: "invalid",
	});
	assert.equal(
		findSeats("Mo", guests).matches[0].table,
		"1"
	);
});

test("parseTables rejects malformed data", () => {
	assert.throws(() => parseTables("[]"));
	assert.throws(() => parseTables('{"1":"not a list"}'));
	assert.throws(() => parseTables("not json"));
});

function call(req, env) {
	const saved = process.env.SEATING_TABLES;
	if (env === undefined) delete process.env.SEATING_TABLES;
	else process.env.SEATING_TABLES = env;
	const res = {
		headers: {},
		statusCode: 200,
		body: undefined,
		setHeader(k, v) {
			this.headers[k.toLowerCase()] = v;
		},
		status(code) {
			this.statusCode = code;
			return this;
		},
		json(body) {
			this.body = body;
			return this;
		},
	};
	try {
		handler(req, res);
	} finally {
		if (saved === undefined)
			delete process.env.SEATING_TABLES;
		else process.env.SEATING_TABLES = saved;
	}
	return res;
}

test("API returns only the match, never the whole list, and is not cached", () => {
	const res = call(
		{ method: "POST", body: { name: "anna coen" } },
		JSON.stringify(TABLES)
	);
	assert.equal(res.statusCode, 200);
	assert.equal(res.headers["cache-control"], "no-store");
	assert.deepEqual(res.body, {
		status: "found",
		matches: [{ name: "Anna Coen", table: "4" }],
	});
	assert.ok(!JSON.stringify(res.body).includes("Picard"));
});

test("API rejects GET and fails closed without data", () => {
	assert.equal(
		call({ method: "GET" }, JSON.stringify(TABLES))
			.statusCode,
		405
	);
	const missing = call(
		{ method: "POST", body: { name: "anna" } },
		undefined
	);
	assert.equal(missing.statusCode, 500);
	assert.equal(missing.body.matches, undefined);
});
