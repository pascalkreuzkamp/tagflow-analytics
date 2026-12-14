import { describe, expect, it } from "vitest";
import { extractionNoteHtml, libraryPrefix, planImport } from "../src/zotero/notes";
import { findExtraction, parseSourceNoteBody } from "../src/data/zotflow";
import { LWM_SCHEMA, PROJECT, lwmEntries, testYaml } from "./helpers";
import { legacyEntries } from "../src/data/extraction";
import { fixtureJson } from "./helpers";

/** Rough stand-in for ZotFlow's html2md on our note HTML. */
function html2md(html: string): string {
	const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
	const title = /<strong>(.*?)<\/strong>/.exec(html)?.[1] ?? "";
	const pre = /<pre>([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? "";
	return `**${unesc(title)}**\n\n\`\`\`\n${unesc(pre)}\`\`\``;
}

describe("Extraktionsnotiz für Zotero", () => {
	it("übersteht HTML → Markdown → YAML für alle 226 Paper", () => {
		for (const e of lwmEntries()) {
			if (!e.record || !e.record.included) continue;
			const md = `<!-- ZF_NOTE_BEG_K${e.key} -->\n${html2md(extractionNoteHtml(PROJECT, e.record, LWM_SCHEMA, testYaml))}\n<!-- ZF_NOTE_END_K${e.key} -->`;
			const ex = findExtraction(parseSourceNoteBody(md), PROJECT, testYaml);
			expect(ex?.errors).toEqual([]);
			expect(ex?.record).toEqual(e.record);
		}
	});

	it("plant den Import", () => {
		const legacy = legacyEntries(fixtureJson(), PROJECT);
		const plan = planImport(legacy, (k) => k !== "ZD8V43VJ", (k) => k === "KRDETJVJ");
		expect(plan.excluded).toHaveLength(6);
		expect(plan.alreadyInZotero).toEqual(["KRDETJVJ"]);
		expect(plan.withoutNote).toEqual(["ZD8V43VJ"]);
		expect(plan.todo).toHaveLength(224);
	});

	it("Bibliothekspfade", () => {
		expect(libraryPrefix("group:6784969")).toBe("groups/6784969");
		expect(libraryPrefix("user:12")).toBe("users/12");
		expect(libraryPrefix("user")).toBeNull();
	});
});

import { yamlFromNoteHtml } from "../src/zotero/notes";
describe("YAML aus Zotero-HTML", () => {
	it("liest den <pre>-Block zurück, auch nach Bearbeitung in Zotero", () => {
		const e = lwmEntries().find((x) => x.record?.included)!;
		const html = extractionNoteHtml(PROJECT, e.record!, LWM_SCHEMA, testYaml);
		expect(testYaml.parse(yamlFromNoteHtml(html)!)).toMatchObject({ project: PROJECT });
		expect(yamlFromNoteHtml('<p>x</p><pre class="a">a: 1<br>b: &quot;x&amp;y&quot;</pre>')).toBe('a: 1\nb: "x&y"');
		expect(yamlFromNoteHtml("<p>nichts</p>")).toBeNull();
	});
});
