const Image = require("@11ty/eleventy-img");
const syntaxHighlight = require("@11ty/eleventy-plugin-syntaxhighlight");
const rss = require("@11ty/eleventy-plugin-rss");
const { getMultipleCategoryColors } = require("./src/scripts/category-colors.js");
const { parseProgressItems } = require("./lib/progress-items.js");
const { buildRevenueTable, formatEur, formatPercent } = require("./lib/platform-revenue.js");

module.exports = async function (eleventyConfig) {
	// Plugins
	eleventyConfig.addPlugin(syntaxHighlight); // Code syntax highlighting
	eleventyConfig.addPlugin(rss); // RSS feed generation

	// Note: CSS is processed separately by Tailwind CLI, not copied here

	// Collections
	eleventyConfig.addCollection("insights", (collection) => {
		const now = new Date();
		return collection
			.getFilteredByGlob("src/insights/**/*.md")
			.filter((post) => post.date <= now)
			.sort((a, b) => b.date - a.date);
	});

	eleventyConfig.addCollection(
		"featuredInsights",
		(collection) => {
			const now = new Date();
			return collection
				.getFilteredByGlob("src/insights/**/*.md")
				.filter((post) => post.data.featured === true && post.date <= now)
				.sort((a, b) => b.date - a.date);
		}
	);

	// Filters
	eleventyConfig.addFilter("dateFormat", (date) => {
		const options = {
			year: "numeric",
			month: "long",
			day: "numeric",
		};
		return new Date(date).toLocaleDateString(
			"en-US",
			options
		);
	});

	eleventyConfig.addFilter("isoDate", (date) => {
		return new Date(date).toISOString().split("T")[0];
	});

	eleventyConfig.addFilter("shortDate", (date) => {
		const options = { month: "short", day: "numeric" };
		return new Date(date).toLocaleDateString(
			"en-US",
			options
		);
	});

	eleventyConfig.addFilter(
		"excerpt",
		(content, length = 150) => {
			if (!content) return "";
			const text = content.replace(/<[^>]*>/g, "");
			return text.length > length
				? text.substring(0, length) + "..."
				: text;
		}
	);

	eleventyConfig.addFilter("limit", (array, limit) => {
		return array.slice(0, limit);
	});

	// Filter to check if a date is in the past
	eleventyConfig.addFilter("isPast", (dateString) => {
		const date = new Date(dateString);
		const now = new Date();
		return date < now;
	});

	// Shuffle filter for random ordering
	eleventyConfig.addFilter("shuffle", (array) => {
		if (!Array.isArray(array)) return array;
		const shuffled = [...array];
		for (let i = shuffled.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[shuffled[i], shuffled[j]] = [
				shuffled[j],
				shuffled[i],
			];
		}
		return shuffled;
	});

	// Distinct values of a list field across items, e.g. builders | distinctValues("country")
	eleventyConfig.addFilter("distinctValues", (items, key) => {
		const values = new Set();
		(items || []).forEach((item) =>
			(item[key] || []).forEach((v) => values.add(v))
		);
		return [...values];
	});

	// Category colors filter
	eleventyConfig.addFilter("categoryColors", getMultipleCategoryColors);

	// Validates progress board content; a bad item fails the build
	eleventyConfig.addFilter("progressItems", parseProgressItems);

	// /data page: revenue table model and number formats; bad data fails the build
	eleventyConfig.addFilter("revenueTable", buildRevenueTable);
	eleventyConfig.addFilter("eur", formatEur);
	eleventyConfig.addFilter("percent", formatPercent);

	// Image shortcode using Eleventy Image
	eleventyConfig.addShortcode(
		"image",
		async function (src, alt, sizes) {
			let metadata = await Image(src, {
				widths: [300, 600, 1200],
				formats: ["webp", "jpeg"],
				outputDir: "./dist/assets/images/",
				urlPath: "/assets/images/",
			});

			let imageAttributes = {
				alt,
				sizes,
				loading: "lazy",
				decoding: "async",
			};

			return Image.generateHTML(metadata, imageAttributes);
		}
	);

	// Pass-through copy
	// Note: src/styles is processed by PostCSS plugin, not copied
	eleventyConfig.addPassthroughCopy("src/scripts");
	eleventyConfig.addPassthroughCopy({ "src/public": "/" });

	// Ignore files
	eleventyConfig.ignores.add(
		"src/public/assets/images/README.md"
	);

	// Watch targets (CSS is handled by the separate Tailwind CLI watcher)
	eleventyConfig.addWatchTarget("src/scripts/");

	return {
		dir: {
			input: "src",
			output: "dist",
			includes: "_includes",
			data: "_data",
		},
		markdownTemplateEngine: "njk",
		htmlTemplateEngine: "njk",
	};
};
