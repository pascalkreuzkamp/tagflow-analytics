import { existsSync, writeFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { applySchema } from "../src/data/fields";
import { Project, parseProjectNote, renderProjectNote } from "../src/data/project";
import { parseSchema, schemaToObject } from "../src/data/schema";
import { extractionToObject, parseExtractionBlock } from "../src/data/extraction";
import { lwmConfig } from "./fixtures/lwm-config";
import { LWM_SCHEMA, PROJECT, lwmEntries, readFixture, testYaml } from "./helpers";

export function lwmProject(): Project {
	return {
		name: PROJECT,
		library: "group:6784969",
		collection: "06_Lesesammlung/03 Korpus nach Thema",
		subcollectionsAs: "topic",
		description: "Systematisches Mapping Review zu Kompression, Robustheit und Evaluation latenter World Models für die Planung.",
		schema: LWM_SCHEMA,
		criteria: { include: [], exclude: [], rules: [] },
		config: lwmConfig(),
	};
}

const FIXTURE = join(__dirname, "fixtures", "project-lwm.md");

describe("Projektnotiz", () => {
	it("Schema übersteht YAML hin und zurück", () => {
		const obj = testYaml.parse(testYaml.stringify(schemaToObject(LWM_SCHEMA)));
		const { schema, errors } = parseSchema(obj);
		expect(errors).toEqual([]);
		expect(schema.fields).toEqual(LWM_SCHEMA.fields);
	});

	it("Projektnotiz übersteht Rendern und Lesen, Prosa bleibt", () => {
		const p = lwmProject();
		const md = renderProjectNote(p, testYaml);
		if (process.env.UPDATE_FIXTURES || !existsSync(FIXTURE)) writeFileSync(FIXTURE, md);
		const back = parseProjectNote(md, testYaml);
		expect(back.errors).toEqual([]);
		expect(back.project.schema.fields).toEqual(p.schema.fields);
		expect(back.project.config.gaps.map((g) => g.id)).toEqual(p.config.gaps.map((g) => g.id));
		expect(back.project.config.matrix_presets).toHaveLength(p.config.matrix_presets.length);
		expect(back.project.collection).toBe(p.collection);
		const edited = md.replace("## Gaps", "Eigene Notiz zwischen den Blöcken.\n\n## Gaps");
		const again = renderProjectNote({ ...p, config: { ...p.config, gaps: p.config.gaps.slice(0, 2) } }, testYaml, edited, ["gaps"]);
		expect(again).toContain("Eigene Notiz zwischen den Blöcken.");
		expect(parseProjectNote(again, testYaml).project.config.gaps).toHaveLength(2);
		applySchema(LWM_SCHEMA);
	});

	it("context collections survive render and parse", () => {
		const p = { ...lwmProject(), context: [{ label: "Reviews", collection: "04_Context/Surveys" }, { label: "Foundations", collection: "04_Context/Foundation" }, { label: "Foundations", collection: "06_Lesesammlung/01 Foundations" }] };
		const back = parseProjectNote(renderProjectNote(p, testYaml), testYaml);
		expect(back.project.context).toEqual(p.context);
		applySchema(LWM_SCHEMA);
	});

	it("Fixture ist aktuell", () => {
		expect(readFixture("project-lwm.md")).toBe(renderProjectNote(lwmProject(), testYaml));
	});

	it("Extraktionsblock übersteht YAML hin und zurück", () => {
		for (const e of lwmEntries().slice(0, 40)) {
			if (!e.record) continue;
			const text = testYaml.stringify(extractionToObject(e.record, LWM_SCHEMA));
			const { record, errors } = parseExtractionBlock(testYaml.parse(text));
			expect(errors).toEqual([]);
			expect(record).toEqual(e.record);
		}
	});
});

describe("facet level", () => {
	it("reads and writes facet: more", () => {
		const { schema } = parseSchema({ a: { type: "single", values: ["x"], facet: "more" }, b: { type: "multi", values: ["y"] }, c: { type: "single", facet: false } }, 1);
		expect(schema.fields.map((f) => f.facet)).toEqual(["more", true, false]);
		const o = schemaToObject(schema) as Record<string, Record<string, unknown>>;
		expect(o.a.facet).toBe("more");
		expect(o.b.facet).toBeUndefined();
		expect(parseSchema(o, 1).schema.fields.map((f) => f.facet)).toEqual(["more", true, false]);
	});
});
