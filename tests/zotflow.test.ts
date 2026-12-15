import { describe, expect, it } from "vitest";
import { findExtraction, membership, otherRegions, parseSourceNoteBody } from "../src/data/zotflow";
import { readFixture, testYaml } from "./helpers";

const md = readFixture("zotflow/note-with-extraction.md");

describe("ZotFlow-Notizen lesen", () => {
	const body = parseSourceNoteBody(md);

	it("findet Kind-Notizen und Screening", () => {
		expect(body.regions.map((r) => r.key)).toEqual(["MCFMS88H", "TFX12345"]);
		expect(otherRegions(body).map((r) => r.title)).toEqual(["Volltext-Screening: include"]);
	});

	it("liest den Extraktionsblock des Projekts", () => {
		const ex = findExtraction(body, "LWM - Mapping Review", testYaml);
		expect(ex?.errors).toEqual([]);
		expect(ex?.noteKey).toBe("TFX12345");
		expect(ex?.record?.values.D4_efficiency_method).toEqual(["PTQ"]);
		expect(ex?.record?.evidence.D4_efficiency_method).toContain("W4");
		expect(findExtraction(body, "Anderes Projekt", testYaml)).toBeNull();
	});

	it("liest Markierungen mit Kommentar, Tags, Seite und Link", () => {
		expect(body.annotations).toHaveLength(2);
		const [a, b] = body.annotations;
		expect(a).toMatchObject({ key: "AN000001", type: "highlight", color: "#ffd400", page: "3", comment: "Kernargument für RG1.", tags: ["ranking", "core"] });
		expect(a.text).toBe("Rankings flip when the score error exceeds the candidate margin.");
		expect(a.link).toBe("obsidian://zotflow?type=open-annotation&libraryID=6784969&key=AN000001");
		expect(b).toMatchObject({ key: "AN000002", type: "underline", page: "7", comment: "", tags: [] });
	});

	it("bestimmt Sammlung und Untersammlung", () => {
		const paths = [
			"Mapping Review - LWM/06_Lesesammlung/03 Korpus nach Thema/",
			"Mapping Review - LWM/06_Lesesammlung/03 Korpus nach Thema/E1 Kompression und Hardware/",
		];
		expect(membership(paths, "06_Lesesammlung/03 Korpus nach Thema")).toBe("E1 Kompression und Hardware");
		expect(membership(paths.slice(0, 1), "06_Lesesammlung/03 Korpus nach Thema")).toBe("");
		expect(membership(["Mapping Review - LWM/Andere/"], "06_Lesesammlung/03 Korpus nach Thema")).toBeNull();
	});
});

import { legacyEntries } from "../src/data/extraction";
import { buildProjectCorpus, noteMetaFromFrontmatter } from "../src/data/loader";
import { assembleEntries } from "../src/data/zotflow";
import type { ParsedNote } from "../src/data/zotflow";
import { LWM_SCHEMA, PROJECT, fixtureJson, fixtureNotes } from "./helpers";

describe("Papers aus Notizen zusammensetzen", () => {
	const legacy = legacyEntries(fixtureJson(), PROJECT);
	const plain: ParsedNote[] = fixtureNotes().map((meta) => ({ meta, body: { regions: [], annotations: [], attachments: [] }, extraction: null }));

	it("ohne Sammlungspfade: Übergang über die JSON-Datei, gleiche 226 Paper", () => {
		const { entries } = assembleEntries(plain, legacy, { collection: "06_Lesesammlung/03 Korpus nach Thema", subcollectionTopic: true });
		const c = buildProjectCorpus(entries, LWM_SCHEMA, { includeExcluded: false });
		expect(c.papers).toHaveLength(226);
		expect(c.withoutNote).toEqual([]);
	});

	it("Extraktionsblock der Notiz hat Vorrang, Thema aus Untersammlung", () => {
		const fm = /^---\n([\s\S]*?)\n---/.exec(md)?.[1] ?? "";
		const meta = noteMetaFromFrontmatter("x.md", testYaml.parse(fm) as Record<string, unknown>);
		expect(meta?.collections).toHaveLength(2);
		expect(meta?.readStatus).toBe("Read");
		const body = parseSourceNoteBody(md);
		const note: ParsedNote = { meta: meta!, body, extraction: findExtraction(body, PROJECT, testYaml) };
		const others = plain.filter((n) => n.meta.zoteroKey !== "ZD8V43VJ");
		const { entries } = assembleEntries([note, ...others], legacy, { collection: "06_Lesesammlung/03 Korpus nach Thema", subcollectionTopic: true });
		const c = buildProjectCorpus(entries, LWM_SCHEMA, { includeExcluded: false });
		const p = c.byKey.get("ZD8V43VJ")!;
		expect(p.values.D4_efficiency_method).toEqual(["PTQ"]);
		expect(p.values.D9_measurement_levels).toEqual(["A", "D2"]);
		expect(p.values.D6_strength).toEqual(["bits"]);
		expect(p.topic).toBe("E1 Kompression und Hardware");
		expect(p.keyFinding).toBe("W4 sensitivity differs strongly between latent world models.");
	});

	it("Notiz außerhalb der Projektsammlung zählt nicht", () => {
		const meta = { ...fixtureNotes()[0], collections: ["Mapping Review - LWM/Andere/"] };
		const { entries } = assembleEntries([{ meta, body: { regions: [], annotations: [], attachments: [] }, extraction: null }], [], { collection: "06_Lesesammlung/03 Korpus nach Thema", subcollectionTopic: true });
		expect(entries).toEqual([]);
	});

	it("context collections: papers without extraction, outside the analyses", () => {
		const meta = { ...fixtureNotes()[0], zoteroKey: "CTX00001", collections: ["My Library/04_Context/Foundation/"] };
		const opts = {
			collection: "06_Lesesammlung/03 Korpus nach Thema",
			subcollectionTopic: true,
			context: [{ label: "Foundations", collection: "04_Context/Foundation" }],
		};
		const { entries } = assembleEntries([{ meta, body: { regions: [], annotations: [], attachments: [] }, extraction: null }], [], opts);
		expect(entries).toEqual([expect.objectContaining({ key: "CTX00001", context: "Foundations", record: null, topic: "" })]);
		const hidden = buildProjectCorpus(entries, LWM_SCHEMA, { includeExcluded: false });
		expect(hidden.papers).toHaveLength(0);
		const c = buildProjectCorpus(entries, LWM_SCHEMA, { includeExcluded: true });
		const p = c.byKey.get("CTX00001")!;
		expect(p.included).toBe(false);
		expect(p.context).toBe("Foundations");
		expect(p.values.inclusion).toEqual(["Foundations"]);
	});
});

import { yamlBlockOf } from "../src/data/zotflow";
describe("YAML-Block in verschiedenen Markdown-Formen", () => {
	const y = "project: P\nD4:\n  - PTQ\n";
	it.each([
		["```yaml\n" + y + "```", y],
		["```\n" + y + "```", y],
		["    project: P\n    D4:\n      - PTQ", "project: P\nD4:\n  - PTQ"],
	])("%#", (code, want) => {
		expect(yamlBlockOf("**TagFlow · P**\n\n" + code)?.trim()).toBe(want.trim());
	});
});

describe("Anhänge", () => {
	it("liest den PDF-Link", () => {
		expect(parseSourceNoteBody(md).attachments).toEqual([
			{ name: "24488_What_Must_Quantization_P.pdf", link: "obsidian://zotflow?type=open-attachment&libraryID=6784969&key=P4YKT63M" },
		]);
	});
});

describe("renamed collections", () => {
	it("names the collections next to a collection no note is in", async () => {
		const { collectionPathsOf, missingCollectionHint } = await import("../src/data/zotflow");
		const seen = new Set(collectionPathsOf(["My Library/R/06/03 By Topic/E1 x/", "My Library/R/06/03 By Topic/", "My Library/R/06/01 Foundations/", "My Library/R/06/"]));
		expect(seen.has("R/06/03 By Topic")).toBe(true);
		expect(missingCollectionHint("R/06/03 By Topic", seen)).toBeNull();
		expect(missingCollectionHint("R/06/03 Korpus nach Thema", seen)).toBe(
			'No ZotFlow note is in the collection "R/06/03 Korpus nach Thema". Collections in "R/06": R/06/01 Foundations, R/06/03 By Topic. If it was renamed in Zotero, TagFlow follows it by its key when network access is on; otherwise change it in the project note.'
		);
		expect(missingCollectionHint("anything", new Set())).toBeNull();
	});
});
