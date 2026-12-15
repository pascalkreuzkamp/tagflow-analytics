import { describe, expect, it } from "vitest";
import { pathsToCheck, reconcileCollections } from "../src/data/collectionKeys";
import { Project, parseProjectNote, renderProjectNote } from "../src/data/project";
import { lwmConfig } from "./fixtures/lwm-config";
import { LWM_SCHEMA, PROJECT, testYaml } from "./helpers";

const base = (): Project => ({
	name: PROJECT,
	library: "user:1",
	subcollectionsAs: "topic",
	description: "",
	schema: LWM_SCHEMA,
	criteria: { include: [], exclude: [], rules: [] },
	config: lwmConfig(),
	collection: "R/06_Lesesammlung/03 By Topic",
	inbox: "R/06_Snowballing",
	context: [{ label: "Reviews", collection: "R/04_Context/Surveys" }],
});

describe("collection keys", () => {
	it("learns the key of every path the project names", () => {
		const zotero = new Map([
			["AAAAAAAA", "R/06_Lesesammlung/03 By Topic"],
			["BBBBBBBB", "R/06_Snowballing"],
			["CCCCCCCC", "R/04_Context/Surveys"],
		]);
		const r = reconcileCollections(base(), zotero);
		expect(r.changed).toBe(true);
		expect(r.renamed).toEqual([]);
		expect(r.project.collectionKeys).toEqual({
			"R/06_Lesesammlung/03 By Topic": "AAAAAAAA",
			"R/06_Snowballing": "BBBBBBBB",
			"R/04_Context/Surveys": "CCCCCCCC",
		});
		expect(reconcileCollections(r.project, zotero).changed).toBe(false);
	});

	it("follows a renamed parent collection to the new paths", () => {
		const p = {
			...base(),
			collectionKeys: { "R/06_Lesesammlung/03 By Topic": "AAAAAAAA", "R/06_Snowballing": "BBBBBBBB", "R/04_Context/Surveys": "CCCCCCCC" },
		};
		const zotero = new Map([
			["AAAAAAAA", "R/07_Reading/03 By Topic"],
			["BBBBBBBB", "R/06_Snowballing"],
			["CCCCCCCC", "R/04_Context/Surveys"],
		]);
		const r = reconcileCollections(p, zotero);
		expect(r.renamed).toEqual([{ from: "R/06_Lesesammlung/03 By Topic", to: "R/07_Reading/03 By Topic" }]);
		expect(r.project.collection).toBe("R/07_Reading/03 By Topic");
		expect(r.project.collectionKeys?.["R/07_Reading/03 By Topic"]).toBe("AAAAAAAA");
		expect(r.project.collectionKeys?.["R/06_Lesesammlung/03 By Topic"]).toBeUndefined();
	});

	it("keeps an unknown path and reports it missing", () => {
		const r = reconcileCollections(base(), new Map([["BBBBBBBB", "R/06_Snowballing"]]));
		expect(r.missing).toEqual(["R/06_Lesesammlung/03 By Topic", "R/04_Context/Surveys"]);
		expect(r.project.collection).toBe("R/06_Lesesammlung/03 By Topic");
	});

	it("asks Zotero only for missing keys or paths no note is in; an empty inbox is fine", () => {
		const keys = { "R/06_Lesesammlung/03 By Topic": "AAAAAAAA", "R/06_Snowballing": "BBBBBBBB", "R/04_Context/Surveys": "CCCCCCCC" };
		const seen = new Set(["R/06_Lesesammlung/03 By Topic", "R/04_Context/Surveys"]);
		expect(pathsToCheck({ ...base(), collectionKeys: keys }, seen)).toEqual([]);
		expect(pathsToCheck({ ...base(), collectionKeys: keys }, new Set(["R/04_Context/Surveys"]))).toEqual(["R/06_Lesesammlung/03 By Topic"]);
		expect(pathsToCheck(base(), seen)).toHaveLength(3);
	});

	it("survives the project note frontmatter", () => {
		const p = { ...base(), collectionKeys: { "R/06_Lesesammlung/03 By Topic": "AAAAAAAA" } };
		const md = renderProjectNote(p, testYaml);
		expect(md).toContain("collection-keys:");
		expect(parseProjectNote(md, testYaml).project.collectionKeys).toEqual({ "R/06_Lesesammlung/03 By Topic": "AAAAAAAA" });
	});
});
