// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { requests, setResponder } from "./mocks/obsidian";
import { DataService } from "../src/DataService";
import { DEFAULT_SETTINGS } from "../src/settings";
import { extractionNoteHtml } from "../src/zotero/notes";
import { LWM_SCHEMA, PROJECT, lwmEntries, readFixture, testYaml } from "./helpers";

const NOTE = "Source/Mapping Review - LWM/@anonymousauthorsWhatMustQuantization2026.md";

function setup() {
	const files = new Map<string, string>([
		[DEFAULT_SETTINGS.projectPath, readFixture("project-lwm.md")],
		[NOTE, readFixture("zotflow/note-with-extraction.md")],
	]);
	const fm = testYaml.parse(/^---\n([\s\S]*?)\n---/.exec(files.get(NOTE) as string)?.[1] ?? "") as Record<string, unknown>;
	const app = {
		vault: {
			adapter: { exists: async (p: string) => files.has(p), read: async (p: string) => files.get(p) as string, write: async () => undefined },
			getMarkdownFiles: () => [{ path: NOTE }],
			cachedRead: async (f: { path: string }) => files.get(f.path) ?? "",
			on: () => ({}),
		},
		metadataCache: { getFileCache: () => ({ frontmatter: fm }), on: () => ({}) },
	};
	const settings = { ...DEFAULT_SETTINGS, extractionPath: "", allowNetwork: true, zoteroApiKey: "test-key" };
	const ds = new DataService({ app, settings, registerEvent: () => undefined, register: () => undefined } as never);
	return { ds, files };
}

describe("Speichern in Zotero", () => {
	it("aktualisiert die Notiz mit Versionsprüfung und zeigt die Änderung sofort", async () => {
		const { ds } = setup();
		const s = await ds.reload();
		const current = s!.notes.get("ZD8V43VJ")!.extraction!.record!;
		requests.length = 0;
		setResponder((r) =>
			r.method === "PATCH"
				? { status: 204, headers: { "last-modified-version": "6" } }
				: { status: 200, json: { version: 5, data: { note: extractionNoteHtml(PROJECT, current, LWM_SCHEMA, testYaml) } } }
		);
		const edited = { ...current, values: { ...current.values, D4_efficiency_method: ["PTQ", "QAT"] } };
		await ds.saveExtraction("ZD8V43VJ", edited);
		const patch = requests.find((r) => r.method === "PATCH")!;
		expect(patch.url).toBe("https://api.zotero.org/groups/6784969/items/TFX12345");
		expect(patch.headers?.["If-Unmodified-Since-Version"]).toBe("5");
		expect(JSON.parse(patch.body!).note).toContain("QAT");
		expect(ds.state!.corpus.byKey.get("ZD8V43VJ")!.values.D4_efficiency_method).toEqual(["PTQ", "QAT"]);
		expect(ds.state!.pending.has("ZD8V43VJ")).toBe(true);
	});

	it("verweigert, wenn die Notiz in Zotero inzwischen anders ist", async () => {
		const { ds } = setup();
		const s = await ds.reload();
		const current = s!.notes.get("ZD8V43VJ")!.extraction!.record!;
		const other = { ...current, values: { ...current.values, D4_efficiency_method: ["pruning"] } };
		requests.length = 0;
		setResponder(() => ({ status: 200, json: { version: 9, data: { note: extractionNoteHtml(PROJECT, other, LWM_SCHEMA, testYaml) } } }));
		await expect(ds.saveExtraction("ZD8V43VJ", current)).rejects.toThrow(/geändert/);
		expect(requests.some((r) => r.method === "PATCH")).toBe(false);
	});

	it("legt eine Notiz an, wenn noch keine existiert, aber nicht zweimal", async () => {
		const { ds, files } = setup();
		files.set(NOTE, (files.get(NOTE) as string).replace(/<!-- ZF_NOTE_BEG_TFX12345 -->[\s\S]*?<!-- ZF_NOTE_END_TFX12345 -->/, ""));
		await ds.reload();
		requests.length = 0;
		setResponder(() => ({ status: 200, json: { successful: { 0: { key: "NEWNOTE1" } }, failed: {} } }));
		const rec = lwmEntries().find((e) => e.key === "ZD8V43VJ")!.record!;
		await ds.saveExtraction("ZD8V43VJ", rec);
		expect(requests.filter((r) => r.method === "POST")).toHaveLength(1);
		await expect(ds.saveExtraction("ZD8V43VJ", rec)).rejects.toThrow(/noch nicht synchronisiert/);
	});
});
