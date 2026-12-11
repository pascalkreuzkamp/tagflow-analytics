import { describe, expect, it } from "vitest";
import {
	DEFAULT_READING_CONFIG, NO_STATUS, countStates, extraValue, readStatusFromFrontmatter, readingState, statusLabel, suggestReading,
} from "../src/analysis/reading";
import { noteMetaFromFrontmatter } from "../src/data/loader";
import type { Paper } from "../src/types";
import { loadCorpus } from "./helpers";

const cfg = DEFAULT_READING_CONFIG;

describe("Lesestatus (Reading List+)", () => {
	it("liest Extra-Feld und explizite Frontmatter-Schlüssel", () => {
		const extra = "arXiv: 2401.1\nRead_Status: To Read\nRead_Status_Date: 2026-11-02T10:00:00.000Z";
		expect(extraValue(extra, "Read_Status")).toBe("To Read");
		expect(extraValue(extra, "Read_Status_Date")).toBe("2026-11-02T10:00:00.000Z");
		expect(extraValue("foo: bar", "Read_Status")).toBeNull();
		expect(readStatusFromFrontmatter({ extra })).toEqual({ status: "To Read", date: "2026-11-02T10:00:00.000Z" });
		expect(readStatusFromFrontmatter({ read_status: "Read", extra })).toEqual({ status: "Read", date: "2026-11-02T10:00:00.000Z" });
		expect(readStatusFromFrontmatter({})).toEqual({ status: null, date: null });
		expect(readStatusFromFrontmatter({ extra: "Lesen: Read" }, "Lesen").status).toBe("Read");
	});

	it("übernimmt den Status in NoteMeta", () => {
		const m = noteMetaFromFrontmatter("a.md", { "zotero-key": "ABC", extra: "Read_Status: Reading" });
		expect(m?.readStatus).toBe("Reading");
	});

	it("ordnet Status Zuständen zu", () => {
		const p = (s?: string) => ({ readStatus: s ?? null }) as unknown as Paper;
		expect(readingState(p("Read"), cfg)).toBe("done");
		expect(readingState(p("Skimmed"), cfg)).toBe("active");
		expect(readingState(p("Not Reading"), cfg)).toBe("skip");
		expect(readingState(p("New"), cfg)).toBe("open");
		expect(readingState(p(), cfg)).toBe("open");
		expect(statusLabel("Read")).toBe("📗 Read");
		expect(statusLabel(NO_STATUS)).toContain("ohne Status");
	});

	it("Facette und Vorschläge auf dem Korpus", () => {
		const corpus = loadCorpus();
		expect(corpus.papers.every((p) => p.values.reading?.length === 1)).toBe(true);
		const c = countStates(corpus.papers, cfg);
		expect(c.total).toBe(226);
		const papers = corpus.papers.map((p, i) => (i === 0 ? { ...p, readStatus: "Read" } : p));
		const list = suggestReading(papers, cfg, (k) => (k === papers[1].key ? 0.9 : 0.1), (k) => (k === papers[2].key ? ["RG3", "RG4"] : []), null, 10);
		expect(list).toHaveLength(10);
		expect(list.map((s) => s.paper.key)).not.toContain(papers[0].key);
		expect(list[0].paper.key).toBe(papers[1].key);
		expect(list[1].paper.key).toBe(papers[2].key);
		expect(list[1].reasons.join(" ")).toContain("RG3");
	});
});
