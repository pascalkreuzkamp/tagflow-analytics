import { describe, expect, it } from "vitest";
import type { ExtractionRecord } from "../src/data/extraction";
import type { Project } from "../src/data/project";
import { extractionPrompt, outputTemplate, schemaDraftPrompt, screeningPrompt, supplementPrompt } from "../src/data/prompts";
import { makeField } from "../src/data/schema";
import { applyValueRows, fieldIdError, isStructuralChange, mergeSchema, moveField, putField } from "../src/data/schemaEdit";
import { mergeRecord, parsePastedExtraction, summarizeIssues, supplementFields, validateRecord } from "../src/data/validate";
import { lwmConfig } from "./fixtures/lwm-config";
import { LWM_SCHEMA, PROJECT, lwmEntries, testYaml } from "./helpers";

function project(): Project {
	return {
		name: PROJECT,
		library: "user:1",
		collection: "C",
		subcollectionsAs: "topic",
		description: "Mapping review on latent world models.",
		schema: LWM_SCHEMA,
		criteria: {
			include: ["IC1: latent WM learned from images", "IC2: efficiency, robustness or evaluation"],
			exclude: [{ id: "EC1", text: "video generation only" }],
			rules: [{ id: "R1", text: "latent models only" }],
		},
		config: lwmConfig(),
	};
}

const PAPER = { key: "ABCD1234", title: "A Paper", creators: ["Doe, J."], year: 2026, doi: "10.1/x" };

function record(values: Record<string, unknown>, evidence: Record<string, string> = {}): ExtractionRecord {
	return { project: PROJECT, schemaVersion: 1, extracted: "", included: true, exclusionCriterion: null, values, evidence };
}

describe("prompts", () => {
	it("extraction prompt lists every asked field with its values and the answer template", () => {
		const p = project();
		const text = extractionPrompt(p, PAPER, "2026-12-14");
		for (const f of p.schema.fields) expect(text).toContain(`### ${f.id}`);
		expect(text).toContain("`PTQ`");
		expect(text).toContain("- IC1: latent WM learned from images");
		expect(text).toContain("- EC1: video generation only");
		expect(text).toContain("- R1: latent models only");
		expect(text).toContain("Zotero key: ABCD1234");
		const tpl = /## Answer template\n```yaml\n([\s\S]*?)```/.exec(text)?.[1] ?? "";
		const parsed = testYaml.parse(tpl) as Record<string, unknown>;
		expect(parsed.project).toBe(PROJECT);
		expect(parsed.schema_version).toBe(1);
		expect(parsed.included).toBe(true);
		expect(Object.keys(parsed)).toEqual(expect.arrayContaining(p.schema.fields.map((f) => f.id)));
		expect(Object.keys(parsed.evidence as object)).toEqual(p.schema.fields.filter((f) => f.evidence).map((f) => f.id));
	});

	it("leaves out fields with ask: false", () => {
		const p = project();
		p.schema = { ...p.schema, fields: p.schema.fields.map((f) => (f.id === "source" ? { ...f, ask: false } : f)) };
		const text = extractionPrompt(p, PAPER, "2026-12-14");
		expect(text).not.toContain("### source");
		expect(outputTemplate(p, p.schema.fields.filter((f) => f.ask), "x")).not.toMatch(/^source:/m);
	});

	it("a pasted template answer parses back to an empty record", () => {
		const p = project();
		const answer = "Here you go:\n```yaml\n" + outputTemplate(p, p.schema.fields, "2026-12-14") + "\n```\n";
		const { record, errors } = parsePastedExtraction(answer, testYaml);
		expect(errors).toEqual([]);
		expect(record?.values).toEqual({});
		expect(record?.evidence).toEqual({});
		expect(record?.schemaVersion).toBe(1);
	});

	it("supplement prompt asks only for the given fields and shows what was coded", () => {
		const text = supplementPrompt(project(), PAPER, ["D16_task_drives_compression"], "2026-12-14", { D16_task_drives_compression: "no" });
		expect(text).toContain("### D16_task_drives_compression");
		expect(text).not.toContain("### D4_efficiency_method");
		expect(text).toContain('D16_task_drives_compression: "no"');
		expect(text).not.toContain("included: true");
	});

	it("screening and schema prompts", () => {
		const s = screeningPrompt(project(), PAPER);
		expect(s).toContain("EC1: video generation only");
		expect(s).toContain("key: ABCD1234");
		const d = schemaDraftPrompt(project(), "D1:\n  type: multi\n");
		expect(d).toContain("Mapping review on latent world models.");
		expect(d).toContain("```yaml\nD1:\n  type: multi\n```");
	});
});

describe("validation", () => {
	const p = { name: PROJECT, schema: LWM_SCHEMA };

	it("the real records have no errors", () => {
		const all = new Map(lwmEntries().filter((e) => e.record && e.record.schemaVersion !== null).map((e) => [e.key, validateRecord(e.record!, p, { missing: false })]));
		const errors = [...all.values()].flat().filter((i) => i.level === "error");
		expect(errors).toEqual([]);
		expect(all.size).toBeGreaterThan(220);
		// values outside the schema: none in the real data
		expect([...all.values()].flat().filter((i) => i.kind === "value")).toEqual([]);
	});

	it("finds wrong values, types, missing evidence and versions", () => {
		const issues = validateRecord(
			{ ...record({ D4_efficiency_method: ["PTQ", "magic"], D15_code: ["yes", "no"], D6_strength: "4 bit", foo: 1 }), schemaVersion: null },
			p
		);
		const kinds = issues.map((i) => `${i.kind}:${i.field ?? ""}`);
		expect(kinds).toContain("version:");
		expect(kinds).toContain("value:D4_efficiency_method");
		expect(kinds).toContain("type:D15_code");
		expect(kinds).toContain("type:D6_strength");
		expect(kinds).toContain("unknown:foo");
		expect(kinds).toContain("evidence:D4_efficiency_method");
		expect(kinds).toContain("missing:D1_model_class");
		expect(issues.find((i) => i.field === "D4_efficiency_method" && i.kind === "value")?.message).toContain("„magic“");
	});

	it("accepts other: …, no-information values and aliases", () => {
		const f = LWM_SCHEMA.fields.find((x) => x.id === "D4_efficiency_method")!;
		const schema = { ...LWM_SCHEMA, fields: LWM_SCHEMA.fields.map((x) => (x.id === f.id ? { ...x, aliases: { quantisation: "PTQ" } } : x)) };
		const issues = validateRecord(record({ D4_efficiency_method: ["other: lookup tables", "quantisation"] }, { D4_efficiency_method: "p. 2" }), { name: PROJECT, schema }, { missing: false });
		expect(issues).toEqual([]);
	});

	it("excluded papers need a known criterion", () => {
		const r = { ...record({}), included: false, exclusionCriterion: "EC9 something" };
		expect(validateRecord(r, p, { criteria: ["EC1", "EC2"] }).map((i) => i.kind)).toEqual(["exclusion"]);
		expect(validateRecord({ ...r, exclusionCriterion: "EC1: video only" }, p, { criteria: ["EC1"] })).toEqual([]);
	});

	it("merges a supplement and picks fields to ask again", () => {
		const base = record({ D4_efficiency_method: ["PTQ"], D15_code: "yes" }, { D4_efficiency_method: "p. 1" });
		const patch = { ...record({ D16_task_drives_compression: "yes" }, { D16_task_drives_compression: "p. 3" }), schemaVersion: 2 };
		const m = mergeRecord(base, patch);
		expect(m.values).toEqual({ D4_efficiency_method: ["PTQ"], D15_code: "yes", D16_task_drives_compression: "yes" });
		expect(m.evidence).toEqual({ D4_efficiency_method: "p. 1", D16_task_drives_compression: "p. 3" });
		expect(m.schemaVersion).toBe(2);

		const schema = { version: 2, fields: [makeField("a", { type: "single" }), makeField("b", { type: "single", since: 2 }), makeField("c", { type: "single", ask: false })] };
		expect(supplementFields(record({ a: "x", b: "y" }), schema)).toEqual(["b"]);
		expect(supplementFields({ ...record({ a: "x", b: "y" }), schemaVersion: 2 }, schema)).toEqual([]);
		expect(supplementFields(record({ b: "y" }), schema)).toEqual(["a", "b"]);
	});

	it("summarises issues by kind", () => {
		const s = summarizeIssues(
			new Map([
				["A", [{ level: "warning", kind: "evidence", field: "x", message: "" }, { level: "warning", kind: "evidence", field: "y", message: "" }]],
				["B", [{ level: "error", kind: "type", field: "x", message: "" }]],
			])
		);
		expect(s.map((e) => [e.kind, e.count, e.keys])).toEqual([["type", 1, ["B"]], ["evidence", 2, ["A"]]]);
	});
});

describe("schema editing", () => {
	it("checks field ids", () => {
		expect(fieldIdError("D17_new", LWM_SCHEMA)).toBeNull();
		expect(fieldIdError("D4_efficiency_method", LWM_SCHEMA)).toContain("gibt es schon");
		expect(fieldIdError("evidence", LWM_SCHEMA)).toContain("reserviert");
		expect(fieldIdError("1x", LWM_SCHEMA)).not.toBeNull();
	});

	it("renaming a value adds an alias", () => {
		const f = makeField("f", { type: "multi", values: ["a", "b"], aliases: { old: "a" } });
		const r = applyValueRows(f, [
			{ from: "a", value: "alpha", description: "first" },
			{ from: "b", value: "b", description: "" },
			{ from: "", value: "c", description: "" },
		]);
		expect(r.values).toEqual(["alpha", "b", "c"]);
		expect(r.descriptions).toEqual({ alpha: "first" });
		expect(r.aliases).toEqual({ a: "alpha", old: "alpha" });
	});

	it("bumps the version on structural changes and records it in the field", () => {
		const a = makeField("f", { type: "single", values: ["x"] });
		const b = { ...a, values: ["x", "y"] };
		expect(isStructuralChange(a, b)).toBe(true);
		expect(isStructuralChange(a, { ...a, label: "Neu", prompt: "?" })).toBe(false);
		const s = putField({ version: 3, fields: [a] }, "f", b, true);
		expect(s.version).toBe(4);
		expect(s.fields[0].since).toBe(4);
		expect(moveField({ version: 1, fields: [a, makeField("g")] }, "g", -1).fields.map((f) => f.id)).toEqual(["g", "f"]);
	});

	it("merges a drafted schema without removing fields", () => {
		const cur = { version: 1, fields: [makeField("a", { type: "single", values: ["x"] }), makeField("b")] };
		const draft = { version: 1, fields: [makeField("a", { type: "single", values: ["x", "y"] }), makeField("c")] };
		const m = mergeSchema(cur, draft);
		expect(m.added).toEqual(["c"]);
		expect(m.changed).toEqual(["a"]);
		expect(m.schema.version).toBe(2);
		expect(m.schema.fields.map((f) => [f.id, f.since])).toEqual([["a", 2], ["b", 1], ["c", 2]]);
	});
});

describe("pasted answers", () => {
	it("a supplement keeps inclusion, a full answer sets it", () => {
		const base = record({ a: "x" });
		const sup = parsePastedExtraction("```yaml\nschema_version: 2\nb: y\n```", testYaml);
		expect(sup.full).toBe(false);
		expect(mergeRecord({ ...base, included: false, exclusionCriterion: "EC1" }, sup.record!, sup.full).included).toBe(false);
		const full = parsePastedExtraction("included: false\nexclusion_criterion: EC2\nb: y\n", testYaml);
		expect(full.full).toBe(true);
		const m = mergeRecord(base, full.record!, full.full);
		expect([m.included, m.exclusionCriterion, m.values]).toEqual([false, "EC2", { a: "x", b: "y" }]);
		expect(parsePastedExtraction("a: [", testYaml).errors[0]).toMatch(/^YAML/);
	});
});
