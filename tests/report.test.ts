import { describe, expect, it } from "vitest";
import { parseYaml } from "./mocks/obsidian";
import { renderBlock, ReportData } from "../src/report/render";
import { blockObject, parseBlockSpec } from "../src/report/spec";
import { buildStaticExport } from "../src/report/static";
import { SimilarityMatrix, paperItem, profileItem, resolveWeights } from "../src/analysis/similarity";
import { profileProblems } from "../src/analysis/neighbors";
import { lwmConfig } from "./fixtures/lwm-config";
import { loadCorpus, parseMarkdownTable, readFixture } from "./helpers";

const corpus = loadCorpus();
const data: ReportData = { corpus, config: lwmConfig(), projectName: "LWM - Mapping Review", thinThreshold: 2 };
const label = (_f: string, v: string) => v;
const block = (yaml: string) => {
	const { spec, errors } = parseBlockSpec(parseYaml(yaml));
	return { out: renderBlock(spec, data, label), errors };
};

describe("tagflow code block: spec", () => {
	it("reads keys, aliases, negated filter values and reports mistakes", () => {
		const { spec, errors } = parseBlockSpec({ view: "papers", filter: { Thema: ["E1", "!R2"] }, columns: ["year", "D8a"], sort: "title", colour: 1 });
		expect(spec.filter.topic).toEqual({ E1: 1, R2: -1 });
		expect(spec.columns).toEqual(["year", "D8_efficiency_hardware"]);
		expect(spec.order).toBe("title");
		expect(errors).toEqual(['unknown key "colour"']);
		expect(parseBlockSpec({ view: "chart" }).errors[0]).toMatch(/view/);
		expect(parseBlockSpec({ view: "matrix" }).errors).toContain("matrix: give a preset, or rows and cols");
		expect(parseBlockSpec({ filter: { nofield: "x" } }).errors).toContain('filter: unknown field "nofield"');
	});

	it("group is a shorthand for where", () => {
		expect(parseBlockSpec({ group: "a" }).spec.where).toEqual({ group: "a" });
		expect(parseBlockSpec({ group: ["a", "b"] }).spec.where).toEqual({ all: [{ group: "a" }, { group: "b" }] });
	});

	it("blockObject leaves defaults out and round-trips", () => {
		const o = blockObject({ view: "matrix", preset: "topic_x_features", mode: "row", filter: { topic: { "E1 x": 1, "R2 y": -1 } } });
		expect(o).toEqual({ view: "matrix", preset: "topic_x_features", mode: "row", filter: { topic: ["E1 x", "!R2 y"] } });
		const back = parseBlockSpec(o).spec;
		expect(back.filter.topic).toEqual({ "E1 x": 1, "R2 y": -1 });
		expect(back.mode).toBe("row");
	});
});

describe("tagflow code block: output", () => {
	it("matrix preset gives table 3.2", () => {
		const { out, errors } = block("view: matrix\npreset: topic_x_features");
		expect(errors).toEqual([]);
		expect(out.warnings).toEqual([]);
		const want = parseMarkdownTable(readFixture("table-3.2.md"));
		const got = parseMarkdownTable(out.markdown);
		expect(got.rows.map((r) => r.slice(1))).toEqual(want.rows.map((r) => r.slice(1)));
		expect(out.matrix?.total).toBe(corpus.papers.filter((p) => p.included).length);
	});

	it("filter by topic code narrows the papers; unknown values warn", () => {
		const all = block("view: papers").out;
		const e1 = block("view: papers\nfilter:\n  topic: E1").out;
		const n = corpus.papers.filter((p) => p.included && p.topicCode === "E1").length;
		expect(n).toBeGreaterThan(0);
		expect(e1.summary).toBe(`${n} included papers`);
		expect(all.summary).toBe(`${corpus.papers.filter((p) => p.included).length} included papers`);
		expect(block("view: papers\nfilter:\n  topic: E99").out.warnings).toEqual(['filter: no value "E99" in Topic']);
	});

	it("paper list: links to the notes, columns, limit", () => {
		const { out } = block("view: papers\ncolumns: [year, D8a]\nlimit: 3");
		const t = parseMarkdownTable(out.markdown);
		expect(t.header).toEqual(["Paper", "Year", expect.stringContaining("D8a")]);
		expect(t.rows).toHaveLength(3);
		expect(out.markdown.split("\n")[2]).toMatch(/^\| \[\[Source\/[^\]]+\\\|[^\]]+\]\] \| \d{4} \|/);
		expect(out.summary).toMatch(/first 3 shown/);
	});

	it("gaps and the hits of one gap", () => {
		const g = block("view: gaps\ngap: RG2\nlist: true").out;
		const t = parseMarkdownTable(g.markdown);
		expect(t.rows[0].slice(0, 1)).toEqual(["RG2"]);
		expect(t.rows[0][2]).toBe("open");
		expect(t.rows[0][4]).toBe("6");
		expect(g.markdown).toContain("**RG2");
		expect(block("view: papers\ngap: RG2").out.summary).toBe("0 included papers");
		expect(block("view: gaps\ngap: RG77").out.warnings).toEqual(['gap "RG77" not found']);
	});

	it("where condition and invalid conditions", () => {
		const n = block('view: papers\nwhere: {field: topic, exists: true}').out;
		expect(n.warnings).toEqual([]);
		expect(block("view: papers\nwhere: {field: nope, in: [x]}").out.warnings[0]).toMatch(/unknown field/);
	});

	it("timeline gives an SVG and a table", () => {
		const { out } = block("view: timeline\ngrain: year");
		expect(out.svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
		expect(out.svg).toContain("<rect");
		expect(parseMarkdownTable(out.markdown).header[0]).toBe("Topic");
	});
});

describe("tagflow code block: neighbors", () => {
	it("lists the k nearest included papers to the planned paper, as the Neighbors tab does", () => {
		const { out, errors } = block("view: neighbors\nk: 15");
		expect(errors).toEqual([]);
		expect(out.warnings).toEqual([]);
		expect(out.summary).toMatch(/^15 nearest of \d+ included papers to /);
		const lines = out.markdown.trim().split("\n");
		expect(lines[0]).toMatch(/^\| # \| Paper \| Sim\. \|/);
		expect(lines[2]).toMatch(/^\| ★ \|/);
		expect(lines).toHaveLength(2 + 1 + 15);
		// same ranking as the similarity matrix of the tab
		const fields = resolveWeights(data.config.similarity.weights);
		const m = new SimilarityMatrix([profileItem("__planned__", data.config.planned_paper, fields), ...corpus.papers.map((p) => paperItem(p, fields))], fields);
		const included = (j: number) => !!corpus.byKey.get(m.items[j].key)?.included;
		const want = m.neighbors(0, 15, 0, included).map((x) => m.items[x.index].key);
		const got = lines.slice(3).map((l) => corpus.papers.find((p) => l.includes(p.note ? p.note.path.replace(/\.md$/, "") : `| ${p.shortName} |`))?.key);
		expect(got).toEqual(want);
	});

	it("takes a paper as reference, leaves it out of its neighbours and warns about unknown keys", () => {
		const ref = corpus.papers.find((p) => p.included) as (typeof corpus.papers)[number];
		const { out } = block(`view: neighbors\nreference: ${ref.key.toLowerCase()}\nk: 5`);
		expect(out.summary).toContain(ref.key);
		expect(out.markdown.trim().split("\n")).toHaveLength(2 + 1 + 5);
		expect(out.markdown.split("\n").slice(3).join("\n")).not.toContain(ref.shortName + "]]");
		expect(block("view: neighbors\nreference: NOPE1234").out.warnings[0]).toMatch(/reference/);
	});

	it("flags profile values that cannot match, e.g. a value split at its commas", () => {
		const planned = data.config.planned_paper;
		expect(profileProblems(planned, corpus.papers)).toEqual([]);
		const field = Object.keys(planned.values)[0];
		const broken = { ...planned, topic: "Z9 Nothing", values: { ...planned.values, [field]: ["image corruption (blur", "noise"], nofield: ["x"] } };
		const msgs = profileProblems(broken, corpus.papers);
		expect(msgs).toContain('unknown field "nofield"');
		expect(msgs.some((m) => m.includes('"image corruption (blur"') && m.includes("quotes"))).toBe(true);
		expect(msgs.some((m) => m.includes('"noise"') && !m.includes("quotes"))).toBe(true);
		expect(msgs).toContain('topic "Z9 Nothing" occurs in no paper');
	});

	it("blockObject keeps reference and k", () => {
		const o = blockObject({ view: "neighbors", reference: "ABCD1234", k: 8 });
		expect(o).toEqual({ view: "neighbors", reference: "ABCD1234", k: 8 });
		expect(parseBlockSpec(o).spec).toMatchObject({ view: "neighbors", reference: "ABCD1234", k: 8 });
		expect(blockObject({ view: "neighbors", reference: "planned" })).toEqual({ view: "neighbors", k: 15 });
	});
});

describe("static export", () => {
	it("writes overview, paper list and timeline", () => {
		const files = buildStaticExport(data, label, "2026-12-14");
		expect(files.map((f) => f.name).sort()).toEqual(["Overview.md", "Papers.md", "Timeline by topic.svg"]);
		const overview = files.find((f) => f.name === "Overview.md")?.content ?? "";
		expect(overview).toMatch(/^---\ntagflow-export: 2026-12-14\n/);
		expect(overview).toContain("## Gaps");
		expect(overview).toContain("![[Timeline by topic.svg]]");
		for (const p of data.config.matrix_presets) expect(overview).toContain(`### ${p.label}`);
		const papers = files.find((f) => f.name === "Papers.md")?.content ?? "";
		expect(parseMarkdownTable(papers).rows).toHaveLength(corpus.papers.filter((p) => p.included).length);
	});
});
