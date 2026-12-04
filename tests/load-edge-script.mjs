// Test harness: loads src/scripts/edge-script.js (a single-file Bunny Edge Script) in a Node vm
// with stubs for the Bunny SDK import, Deno.env and fetch, and exposes its top-level functions.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE_PATH = new URL(
	"../src/scripts/edge-script.js",
	import.meta.url
);
const EXPOSED = [
	"handleFormSubmission",
	"parseFormData",
	"normalizeWebsite",
	"normalizeTeamSize",
	"buildApplicationProperties",
	"sendToMailerLite",
];

// timeScale < 1 shortens the script's timers (e.g. upstream timeouts) so tests stay fast.
export function loadEdgeScript({
	env = {},
	fetch,
	timeScale = 1,
} = {}) {
	const source = readFileSync(SOURCE_PATH, "utf8").replace(
		/^import \* as BunnySDK from .*$/m,
		""
	);
	const exposeLines = EXPOSED.map(
		(name) =>
			`if (typeof ${name} !== "undefined") __exports.${name} = ${name};`
	).join("\n");

	const logs = [];
	const record =
		(level) =>
		(...args) =>
			logs.push({
				level,
				text: args.map(String).join(" "),
			});
	const chain = {
		servePullZone: () => chain,
		onOriginRequest: () => chain,
	};
	const context = vm.createContext({
		BunnySDK: { net: { http: chain } },
		Deno: { env: { get: (key) => env[key] } },
		fetch,
		Response,
		Request,
		FormData,
		URL,
		AbortController,
		AbortSignal,
		setTimeout: (fn, ms, ...args) =>
			setTimeout(fn, ms * timeScale, ...args),
		clearTimeout,
		console: {
			log: record("log"),
			warn: record("warn"),
			error: record("error"),
		},
		__exports: {},
	});
	vm.runInContext(`${source}\n${exposeLines}`, context, {
		filename: "edge-script.js",
	});
	return { ...context.__exports, logs };
}
