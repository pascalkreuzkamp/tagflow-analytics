import { describe, expect, it } from "vitest";
import { parseCitations } from "../src/data/citations";

describe("citations.json", () => {
	it("keeps only edges between known keys, deduplicated, counts in-corpus citations", () => {
		const text = JSON.stringify({
			generated: "2026-12-11",
			edges: [
				{ from: "A", to: "B", via: "s2" },
				{ from: "A", to: "B", via: "title" },
				{ from: "C", to: "B", via: "openalex" },
				{ from: "A", to: "X", via: "s2" },
				{ from: "A", to: "A", via: "s2" },
			],
			unresolved: ["C"],
		});
		const { citations, errors } = parseCitations(text, new Set(["A", "B", "C"]));
		expect(errors).toEqual([]);
		expect(citations?.edges).toHaveLength(2);
		expect(citations?.inCorpusCitations).toEqual({ B: 2 });
		expect(citations?.unresolved).toEqual(["C"]);
	});
	it("reports invalid files", () => {
		expect(parseCitations("{", new Set()).citations).toBeNull();
		expect(parseCitations("{}", new Set()).errors).toHaveLength(1);
	});
});

describe("resolveCitationsPath", () => {
	it("defaults to the project folder", async () => {
		const { resolveCitationsPath, DEFAULT_SETTINGS } = await import("../src/settings");
		expect(resolveCitationsPath({ ...DEFAULT_SETTINGS, projectPath: "Projekte/P/P.md", extractionPath: "" })).toBe("Projekte/P/citations.json");
		expect(resolveCitationsPath({ ...DEFAULT_SETTINGS, projectPath: "Projekte/P/P.md", citationsPath: "x.json" })).toBe("x.json");
	});
});
