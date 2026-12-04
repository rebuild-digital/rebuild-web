// Directory application (/api/builder-application) handler tests.
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEdgeScript } from "./load-edge-script.mjs";

const ENV = {
	NOTION_TOKEN: "test-token",
	NOTION_BUILDERS_DB_ID: "test-db",
	MAILERLITE_API_KEY: "test-key",
	MAILERLITE_GROUP_ID: "test-group",
};
const URL_APPLY = new URL(
	"https://www.rebuild.net/api/builder-application"
);
const EMAIL = "founder@example.eu";

// The values from the reported failure (Android, Chrome): Beta, Team Size "1+", both boxes ticked
function application(overrides = {}) {
	const values = {
		builder_name: "Example Platform",
		email: EMAIL,
		phone: "",
		website: "https://example.eu",
		category: "Community",
		location: "Denmark",
		description:
			"A cooperative social platform for local communities.",
		impact: "200 beta users in Denmark and Sweden.",
		stage: "Beta",
		team_size: "1+",
		consent: "on",
		newsletter: "on",
		...overrides,
	};
	const body = new FormData();
	for (const [key, value] of Object.entries(values))
		if (value !== undefined) body.append(key, value);
	return new Request(URL_APPLY, { method: "POST", body });
}

/**
 * Fake upstreams. Notion enforces its documented request limits (rich text <= 2000 characters);
 * `notion` / `mailerlite` choose the behaviour: "ok", "error" (HTTP 500), "throw" (network error)
 * or "hang" (never answers until aborted).
 */
function upstreams({
	notion = "ok",
	mailerlite = "ok",
} = {}) {
	const calls = [];
	const behave = (mode, okResponse) => (signal) => {
		if (mode === "throw")
			return Promise.reject(new TypeError("fetch failed"));
		if (mode === "error")
			return Promise.resolve(
				new Response('{"message":"boom"}', { status: 500 })
			);
		if (mode === "hang")
			return new Promise((_, reject) =>
				signal?.addEventListener("abort", () =>
					reject(new DOMException("aborted", "AbortError"))
				)
			);
		return Promise.resolve(okResponse());
	};
	const fetch = async (url, init = {}) => {
		const body = init.body ? JSON.parse(init.body) : null;
		calls.push({ url: String(url), body });
		if (String(url).includes("mailerlite")) {
			return behave(
				mailerlite,
				() => new Response('{"id":1}', { status: 200 })
			)(init.signal);
		}
		for (const [name, property] of Object.entries(
			body.properties
		)) {
			for (const part of property.rich_text ||
				property.title ||
				[]) {
				if (part.text.content.length > 2000) {
					return new Response(
						JSON.stringify({
							object: "error",
							status: 400,
							code: "validation_error",
							message: `body.properties.${name}.rich_text[0].text.content.length should be ≤ 2000, instead was ${part.text.content.length}. Value: ${part.text.content.slice(0, 40)}`,
						}),
						{ status: 400 }
					);
				}
			}
		}
		return behave(
			notion,
			() =>
				new Response('{"object":"page","id":"p1"}', {
					status: 200,
				})
		)(init.signal);
	};
	return {
		fetch,
		calls,
		notionCalls: () =>
			calls.filter((c) => c.url.includes("notion")),
	};
}

async function submit(script, request) {
	const response = await script.handleFormSubmission(
		request,
		URL_APPLY,
		{}
	);
	return {
		status: response.status,
		body: await response.json(),
	};
}

test('Team Size "1+" with the reported values is accepted and stored as text', async () => {
	const fake = upstreams();
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
	});
	const { status, body } = await submit(
		script,
		application()
	);

	assert.equal(status, 200);
	assert.equal(body.success, true);
	const [page] = fake.notionCalls();
	assert.deepEqual(page.body.properties["Team Size"], {
		rich_text: [{ text: { content: "1+" } }],
	});
	assert.deepEqual(page.body.properties.Stage, {
		select: { name: "Beta" },
	});
});

test("Team Size: free text is tidied, empty becomes 'Not specified', over 50 characters is a field error", async () => {
	const script = loadEdgeScript({
		env: ENV,
		fetch: upstreams().fetch,
	});
	assert.equal(
		script.normalizeTeamSize("  2 -  5 "),
		"2 - 5"
	);
	assert.equal(
		script.normalizeTeamSize(""),
		"Not specified"
	);
	assert.equal(
		script.normalizeTeamSize(null),
		"Not specified"
	);

	const { status, body } = await submit(
		script,
		application({ team_size: "9".repeat(51) })
	);
	assert.equal(status, 400);
	assert.match(body.fieldErrors.team_size, /50 characters/);
});

test("a website without a scheme is normalised to https", async () => {
	const fake = upstreams();
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
	});
	const { status } = await submit(
		script,
		application({ website: "example.eu/about" })
	);

	assert.equal(status, 200);
	assert.deepEqual(
		fake.notionCalls()[0].body.properties.Website,
		{ url: "https://example.eu/about" }
	);
	assert.equal(
		script.normalizeWebsite(
			"www.linkedin.com/company/example"
		),
		"https://www.linkedin.com/company/example"
	);
	assert.equal(
		script.normalizeWebsite("http://example.eu"),
		"http://example.eu/"
	);
});

test("a website that is not a web address is a field error and nothing is saved", async () => {
	for (const website of [
		"not a website",
		"localhost",
		"javascript:alert(1)",
		"ftp://example.eu",
	]) {
		const fake = upstreams();
		const script = loadEdgeScript({
			env: ENV,
			fetch: fake.fetch,
		});
		const { status, body } = await submit(
			script,
			application({ website })
		);
		assert.equal(status, 400, website);
		assert.ok(body.fieldErrors.website, website);
		assert.equal(fake.notionCalls().length, 0, website);
	}
});

test("answers longer than Notion accepts are field errors, not a generic server error", async () => {
	const fake = upstreams();
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
	});
	const { status, body } = await submit(
		script,
		application({
			description: "x".repeat(2001),
			impact: "y".repeat(2400),
		})
	);

	assert.equal(status, 400);
	assert.match(
		body.fieldErrors.description,
		/2000 characters or fewer \(currently 2001\)/
	);
	assert.match(body.fieldErrors.impact, /currently 2400/);
	assert.deepEqual(
		body.details,
		Object.values(body.fieldErrors)
	);
	assert.equal(fake.notionCalls().length, 0);
});

test("2000 characters exactly is still accepted", async () => {
	const script = loadEdgeScript({
		env: ENV,
		fetch: upstreams().fetch,
	});
	const { status } = await submit(
		script,
		application({ description: "x".repeat(2000) })
	);
	assert.equal(status, 200);
});

test("line breaks submitted as CRLF count as one character, as the form's counter does", async () => {
	const fake = upstreams();
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
	});
	// 1000 characters + 999 CRLF line breaks: 1999 in the browser's maxlength count, 2998 on the wire
	const description = Array(1000).fill("x").join("\r\n");
	const { status } = await submit(
		script,
		application({ description })
	);
	assert.equal(status, 200);
	assert.equal(fake.notionCalls().length, 1);
});

test("missing and invalid fields are reported per field", async () => {
	const script = loadEdgeScript({
		env: ENV,
		fetch: upstreams().fetch,
	});
	const { status, body } = await submit(
		script,
		application({
			builder_name: "",
			email: "founder@",
			stage: "Pre-seed",
			consent: undefined,
		})
	);

	assert.equal(status, 400);
	assert.deepEqual(Object.keys(body.fieldErrors).sort(), [
		"builder_name",
		"consent",
		"email",
		"stage",
	]);
});

for (const mode of ["error", "throw", "hang"]) {
	test(`newsletter opt-in failure (${mode}) does not fail the application`, async () => {
		const fake = upstreams({ mailerlite: mode });
		const script = loadEdgeScript({
			env: ENV,
			fetch: fake.fetch,
			timeScale: 0.001,
		});
		const { status, body } = await submit(
			script,
			application()
		);

		assert.equal(status, 200);
		assert.equal(body.success, true);
		// The application is saved before the newsletter call is made
		assert.ok(fake.calls[0].url.includes("api.notion.com"));
		assert.ok(fake.calls[1].url.includes("mailerlite"));
		assert.ok(
			script.logs.some(
				(l) =>
					l.level === "error" && /MailerLite/.test(l.text)
			)
		);
	});
}

test("no newsletter call without the opt-in", async () => {
	const fake = upstreams();
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
	});
	await submit(
		script,
		application({ newsletter: undefined })
	);
	assert.equal(
		fake.calls.filter((c) => c.url.includes("mailerlite"))
			.length,
		0
	);
});

test("a Notion failure returns a server error without echoing submitted data, and a retry is processed", async () => {
	const fake = upstreams({ notion: "error" });
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
	});

	const first = await submit(script, application());
	assert.equal(first.status, 502);
	assert.equal(
		first.body.details,
		undefined,
		"server errors fall back to the form's own message"
	);

	// Retrying straight away must reach Notion again, not be answered as a duplicate "success"
	const second = await submit(script, application());
	assert.equal(second.status, 502);
	assert.equal(fake.notionCalls().length, 2);

	const logged = script.logs.map((l) => l.text).join("\n");
	assert.ok(
		!logged.includes(EMAIL),
		"the email address is not logged"
	);
	assert.ok(
		!logged.includes("cooperative social platform"),
		"answers are not logged"
	);
});

test("a hanging Notion request times out and returns a server error", async () => {
	const fake = upstreams({ notion: "hang" });
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
		timeScale: 0.001,
	});
	const { status } = await submit(script, application());
	assert.equal(status, 502);
});

test("a corrected resubmission straight after a validation error is processed", async () => {
	const fake = upstreams();
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
	});

	const invalid = await submit(
		script,
		application({ description: "x".repeat(2500) })
	);
	assert.equal(invalid.status, 400);
	const fixed = await submit(script, application());
	assert.equal(fixed.status, 200);
	assert.equal(fake.notionCalls().length, 1);
});

test("a genuine double-submit is still deduplicated", async () => {
	const fake = upstreams();
	const script = loadEdgeScript({
		env: ENV,
		fetch: fake.fetch,
	});
	assert.equal(
		(await submit(script, application())).status,
		200
	);
	assert.equal(
		(await submit(script, application())).status,
		200
	);
	assert.equal(fake.notionCalls().length, 1);
});
