import { describe, expect, it } from "vitest";
import { facetValue, parseNoteDate, shortName, toList } from "../src/data/loader";
import { schemaField } from "../src/data/fields";
import type { SchemaField } from "../src/data/schema";
import { QueryError, compileQuery, runQuery, validateQuery } from "../src/data/query";
import type { Paper, Query } from "../src/types";
import { buildLwm, loadCorpus } from "./helpers";
import { lwmConfig } from "./fixtures/lwm-config";

const corpus = loadCorpus();
const groups = lwmConfig().groups;
const count = (q: Query) => runQuery(corpus.papers, q, groups).length;
const keys = (q: Query) => runQuery(corpus.papers, q, groups).map((p) => p.key).sort();
const valueCount = (field: string, v: string) => corpus.papers.filter((p) => p.values[field].includes(v)).length;

describe("Abschnitt 7: Zahlen des Mapping Review", () => {
	it("lädt 226 eingeschlossene Paper", () => {
		expect(corpus.papers).toHaveLength(226);
		expect(valueCount("review_status", "preprint")).toBe(189);
		expect(valueCount("review_status", "peer-reviewed")).toBe(32);
		expect(valueCount("review_status", "unclear")).toBe(5);
	});
	it("Achsen aus extraction.axes", () => {
		expect(valueCount("axes", "Evaluation")).toBe(177);
		expect(valueCount("axes", "Robustness")).toBe(139);
		expect(valueCount("axes", "Efficiency")).toBe(123);
		expect(corpus.papers.filter((p) => p.values.axes.length === 3)).toHaveLength(31);
	});
	it("Gruppen", () => {
		expect(count({ group: "compression" })).toBe(50);
		expect(count({ group: "shift_tested" })).toBe(147);
		expect(count({ group: "edge_hw" })).toBe(10);
		expect(count({ group: "real_robot" })).toBe(45);
		expect(count({ group: "level_A" })).toBe(7);
		expect(count({ group: "level_D2" })).toBe(122);
		expect(count({ group: "x1" })).toBe(16);
		expect(count({ group: "x2" })).toBe(38);
		expect(count({ group: "frozen_encoder" })).toBe(114);
		expect(count({ group: "task_driven" })).toBe(25);
	});
	it("Einzelwerte D4", () => {
		expect(count({ field: "D4", eq: "PTQ" })).toBe(12);
		expect(count({ field: "D4", eq: "pruning" })).toBe(1);
		expect(count({ field: "D4", eq: "QAT" })).toBe(0);
	});
	it("RG2: Gewichtskompression ∧ X1 = 0, Kontext = 6", () => {
		expect(count({ all: [{ group: "weight_compression" }, { group: "x1" }] })).toBe(0);
		expect(keys({ all: [{ group: "compression" }, { group: "x1" }] })).toEqual([
			"5NA3HNRL", "6CYZ2NEQ", "EVNDEFFN", "KMTJPMLD", "PQSULQRJ", "RNC6ALPI",
		]);
	});
	it("RG6: Edge-HW 10, davon Gewichtskompression 4", () => {
		expect(keys({ all: [{ group: "edge_hw" }, { group: "weight_compression" }] })).toEqual([
			"4G27LMUU", "GB94ZBP8", "KRDETJVJ", "R3ZCFCLF",
		]);
	});
	it("Häufigkeiten aus Abschnitt 3.1 (Stichprobe)", () => {
		expect(valueCount("D9_measurement_levels", "E")).toBe(211);
		expect(valueCount("D9_measurement_levels", "D")).toBe(140);
		expect(valueCount("D9_measurement_levels", "B")).toBe(123);
		expect(valueCount("D9_measurement_levels", "C")).toBe(4);
		expect(valueCount("D8_efficiency_hardware", "Jetson / edge GPU")).toBe(9);
		expect(valueCount("D8_efficiency_hardware", "other embedded")).toBe(3);
		expect(valueCount("D14_statistics", "episodes")).toBe(216);
		expect(valueCount("D14_statistics", "uncertainty")).toBe(170);
		expect(valueCount("D14_statistics", "seeds")).toBe(167);
		expect(valueCount("D15_code", "yes")).toBe(73);
		expect(valueCount("D16_task_drives_compression", "no")).toBe(29);
		expect(count({ group: "visual_shift" })).toBe(59);
	});
});

describe("Loader", () => {
	it("normalisiert Skalare und Listen zu string[]", () => {
		expect(toList("yes")).toEqual(["yes"]);
		expect(toList(null)).toEqual([]);
		expect(toList(["a", "", "a", "b"])).toEqual(["a", "b"]);
	});
	it("fasst other: zusammen, behält den Rohwert", () => {
		const p = corpus.byKey.get("22F7YEA7") as Paper;
		expect(p.values.D1_model_class).toContain("other");
		expect(p.raw.D1_model_class).toContain("other: hierarchical latent WM");
		expect(p.match.D1_model_class.has("other: hierarchical latent WM")).toBe(true);
	});
	it("trennt D und D2 bei D9", () => {
		const d9 = schemaField("D9_measurement_levels") as SchemaField;
		expect(facetValue(d9, "D2 planning objective (cost, candidate ranking)")).toBe("D2");
		expect(facetValue(d9, "D prediction (open-loop error)")).toBe("D");
		expect(facetValue(d9, "other: E system (open-loop task success)")).toBe("other");
	});
	it("verknüpft alle Paper mit Notizen", () => {
		expect(corpus.withoutNote).toEqual([]);
		const p = corpus.byKey.get("ZD8V43VJ") as Paper;
		expect(p.note?.citationKey).toBe("anonymousauthorsWhatMustQuantization2026");
		expect(p.year).toBe(2026);
	});
	it("funktioniert ohne Notizen", () => {
		const c = buildLwm([], { includeExcluded: false });
		expect(c.papers).toHaveLength(226);
		expect(c.withoutNote).toHaveLength(226);
		expect(c.byKey.get("ZD8V43VJ")?.title).toBe("What Must Quantization Preserve in Latent World Models?");
	});
	it("lädt auf Wunsch die 6 ausgeschlossenen", () => {
		const c = loadCorpus(true);
		expect(c.papers).toHaveLength(232);
		expect(c.papers.filter((p) => !p.included)).toHaveLength(6);
		expect(c.papers.filter((p) => p.values.inclusion[0] === "excluded")).toHaveLength(6);
	});
	it("Thema mit Code", () => {
		const p = corpus.byKey.get("ZD8V43VJ") as Paper;
		expect(p.topicCode).toBe("E1");
		expect(p.axisFamily).toBe("E");
		expect(corpus.order.topic).toHaveLength(11);
	});
	it("Tags nur aus erlaubten Namensräumen", () => {
		const c = loadCorpus(false, ["topic", "axis"]);
		const p = c.byKey.get("ZD8V43VJ") as Paper;
		expect(p.values.tags).toEqual(["axis/Efficiency", "axis/Evaluation", "topic/E1"]);
	});
	it("Datum und Kurzname", () => {
		expect(parseNoteDate("2026-11-09", 2026)).toEqual({ year: 2026, month: "2026-11" });
		expect(parseNoteDate("2026", 2026)).toEqual({ year: 2026, month: null });
		expect(parseNoteDate("November 2025", null)).toEqual({ year: 2025, month: "2025-11" });
		expect(parseNoteDate("", 2024)).toEqual({ year: 2024, month: null });
		expect(shortName("WM-Quant: Rollout-Aware Quantization")).toBe("WM-Quant");
		expect(shortName("What Must Quantization Preserve in Latent World Models?")).toBe("What Must Quantization Preserve in …");
	});
});

describe("Abfragesprache", () => {
	it("Kurzformen und Operatoren", () => {
		expect(count({ field: "X1", eq: "yes" })).toBe(16);
		expect(count({ field: "topic", eq: "E1" })).toBe(16);
		expect(count({ field: "D4", not_in: ["none"] })).toBe(226 - 109 + 0);
		expect(count({ any: [{ field: "D4", eq: "PTQ" }, { field: "D4", eq: "pruning" }] })).toBe(13);
		expect(count({ none: [{ group: "compression" }] })).toBe(176);
		expect(count({ field: "D7", exists: false })).toBe(79);
	});
	it("meldet Fehler", () => {
		expect(validateQuery({ field: "D99", eq: "x" }, groups)).toHaveLength(1);
		expect(validateQuery({ group: "nope" }, groups)).toHaveLength(1);
		expect(validateQuery({ field: "D4" }, groups)).toHaveLength(1);
		expect(() => compileQuery({ group: "a" }, { a: { group: "b" }, b: { group: "a" } })).toThrow(QueryError);
	});
});

describe("saved view settings", () => {
	it("restore only known keys of the same type", async () => {
		const { assignViewState, pickViewState } = await import("../src/ui/viewState");
		const tab = { mode: "sim", k: 5, pull: true, shape: null as string | null, axis: { field: "topic" } };
		const keys = ["mode", "k", "pull", "shape", "axis"] as (keyof typeof tab)[];
		const changed = assignViewState(tab, keys, { mode: "cite", k: "7", pull: false, shape: "D13", axis: { field: "D4" }, evil: 1 });
		expect(changed).toEqual(["mode", "pull", "shape", "axis"]);
		expect(tab).toEqual({ mode: "cite", k: 5, pull: false, shape: "D13", axis: { field: "D4" } });
		const saved = pickViewState(tab, keys);
		tab.axis.field = "x";
		expect(saved.axis).toEqual({ field: "D4" });
	});
});
