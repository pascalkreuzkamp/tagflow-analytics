import { describe, expect, it } from "vitest";
import { aiLabel, aiScreeningToObject, aiScreeningsFromJson, levelOf, parseAiScreening, sameAiScreening } from "../src/data/aiScreening";
import { extractionToObject, parseExtractionBlock, sameRecord } from "../src/data/extraction";
import { buildProjectCorpus } from "../src/data/loader";
import { renderBlock, ReportData } from "../src/report/render";
import { parseBlockSpec } from "../src/report/spec";
import { lwmConfig } from "./fixtures/lwm-config";
import { LWM_SCHEMA, lwmEntries } from "./helpers";

const SCRIPT = {
	score: 0.517,
	level: "medium",
	words_analyzed: 1830,
	em_dashes_per_1k: 3.83,
	semicolons_per_1k: 0.55,
	llm_markers_per_1k: 6.01,
	sentence_len_cv: 0.341,
	matched_markers: ["leverage", "notably"],
	corpus_percentile: 96.8,
};

describe("AI screening", () => {
	it("reads the script output and keeps the sub-signals", () => {
		const a = parseAiScreening(SCRIPT)!;
		expect(a.score).toBe(0.517);
		expect(a.level).toBe("medium");
		expect(a.percentile).toBe(96.8);
		expect(a.words).toBe(1830);
		expect(a.markers).toEqual(["leverage", "notably"]);
		expect(a.signals).toEqual({ em_dashes_per_1k: 3.83, semicolons_per_1k: 0.55, llm_markers_per_1k: 6.01, sentence_len_cv: 0.341 });
		expect(aiLabel(a)).toBe("0.52 · medium · P97");
		expect(parseAiScreening({ level: "low" })).toBeNull();
		expect(levelOf(0.6)).toBe("high");
		expect(parseAiScreening({ score: 0.1 })!.level).toBe("low");
	});

	it("survives the round trip through the note format", () => {
		const a = parseAiScreening(SCRIPT)!;
		const back = parseAiScreening(aiScreeningToObject(a))!;
		expect(sameAiScreening(a, back)).toBe(true);
		const { record } = parseExtractionBlock({ project: "P", schema_version: 1, included: true, D1: "x", ai_screening: aiScreeningToObject(a) });
		expect(record!.values).toEqual({ D1: "x" });
		expect(record!.aiScreening!.score).toBe(0.517);
		const again = parseExtractionBlock(extractionToObject(record!)).record!;
		expect(sameRecord(record!, again)).toBe(true);
		const without = parseExtractionBlock({ project: "P", included: true }).record!;
		expect(sameRecord(without, { ...without, aiScreening: undefined })).toBe(true);
	});

	it("accepts the script output and an extraction file", () => {
		expect([...aiScreeningsFromJson({ AAA: SCRIPT, BBB: { nope: 1 } }).keys()]).toEqual(["AAA"]);
		const fromExtraction = aiScreeningsFromJson({ papers: [{ key: "CCC", ai_style_signals: SCRIPT }, { key: "DDD" }] });
		expect([...fromExtraction.keys()]).toEqual(["CCC"]);
	});

	it("becomes a facet value, a column and a sort order", () => {
		const entries = lwmEntries();
		const scored = entries.slice(0, 3).map((e) => e.key);
		entries[0].record = { ...entries[0].record!, aiScreening: parseAiScreening({ score: 0.7, level: "high" }) };
		entries[1].record = { ...entries[1].record!, aiScreening: parseAiScreening({ score: 0.2, level: "low" }) };
		entries[2].record = { ...entries[2].record!, aiScreening: parseAiScreening({ score: 0.4, level: "medium" }) };
		const corpus = buildProjectCorpus(entries, LWM_SCHEMA, { includeExcluded: false });
		expect(corpus.order.ai).toEqual(["high", "medium", "low", "none"]);
		expect(corpus.byKey.get(scored[0])!.values.ai).toEqual(["high"]);
		expect(corpus.papers.filter((p) => p.values.ai[0] === "none")).toHaveLength(corpus.papers.length - 3);

		const data: ReportData = { corpus, config: lwmConfig(), projectName: "LWM", thinThreshold: 2 };
		const { spec } = parseBlockSpec({ view: "papers", filter: { ai: ["high", "medium", "low"] }, sort: "ai", columns: ["ai"] });
		const out = renderBlock(spec, data, (_f, v) => v);
		const lines = out.markdown.split("\n").filter((l) => l.startsWith("|")).slice(2);
		expect(lines).toHaveLength(3);
		expect(lines[0]).toContain("0.70 · high");
		expect(lines[2]).toContain("0.20 · low");
	});
});

describe("AI screening: matching keys", () => {
	it("finds papers by key, by attachment name and by title", async () => {
		const { resolveScreeningKeys } = await import("../src/data/aiScreening");
		const a = parseAiScreening({ score: 0.3 })!;
		const screenings = new Map([["NEWKEY01", a], ["22F7YEA7", a], ["OLDKEY99", a], ["LOST0000", a]]);
		const targets = [
			{ key: "NEWKEY01", title: "One", attachments: [] },
			{ key: "ZB5WN9I8", title: "Escaping Latent Traps", attachments: ["22F7YEA7.pdf"] },
			{ key: "ZZZZZZZZ", title: "Planning in 8 Tokens: A Compact Tokenizer", attachments: [] },
		];
		const titles = new Map([["OLDKEY99", "Planning in 8 tokens — a compact tokenizer"]]);
		const { resolved, unresolved } = resolveScreeningKeys(screenings, targets, titles);
		expect([...resolved.keys()].sort()).toEqual(["NEWKEY01", "ZB5WN9I8", "ZZZZZZZZ"]);
		expect(resolved.get("ZB5WN9I8")!.from).toBe("22F7YEA7");
		expect(unresolved).toEqual(["LOST0000"]);
	});
});
