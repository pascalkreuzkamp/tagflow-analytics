import { readFileSync } from "fs";
import { join } from "path";
import * as yaml from "js-yaml";
import { applyGroups } from "../src/data/query";
import { applySchema } from "../src/data/fields";
import { legacyEntries } from "../src/data/extraction";
import { LoadOptions, SourceEntry, buildProjectCorpus, noteMetaFromFrontmatter } from "../src/data/loader";
import type { Yaml } from "../src/data/project";
import type { Corpus, NoteMeta } from "../src/types";
import { lwmConfig, lwmSchema } from "./fixtures/lwm-config";

const FIX = join(__dirname, "fixtures");

export function readFixture(name: string): string {
	return readFileSync(join(FIX, name), "utf8");
}

export function fixtureJson(): unknown {
	return JSON.parse(readFixture("extraction_all.json"));
}

export function fixtureNotes(): NoteMeta[] {
	const raw = JSON.parse(readFixture("notes.json")) as { path: string; frontmatter: Record<string, unknown> }[];
	return raw.map((n) => noteMetaFromFrontmatter(n.path, n.frontmatter)).filter((n): n is NoteMeta => n !== null);
}

export const PROJECT = "LWM - Mapping Review";
export const LWM_SCHEMA = lwmSchema(fixtureJson());
applySchema(LWM_SCHEMA);

export const testYaml: Yaml = {
	parse: (s) => yaml.load(s),
	stringify: (v) => yaml.dump(v, { lineWidth: -1, noRefs: true }),
};

/** Papers of extraction_all.json as the notes would deliver them. */
export function lwmEntries(notes: NoteMeta[] = fixtureNotes(), json: unknown = fixtureJson()): SourceEntry[] {
	const byKey = new Map(notes.map((n) => [n.zoteroKey, n]));
	return legacyEntries(json, PROJECT).map((e) => ({ key: e.key, note: byKey.get(e.key) ?? null, record: e.record, topic: e.topic }));
}

export function buildLwm(notes: NoteMeta[], opts: LoadOptions): Corpus {
	return buildProjectCorpus(lwmEntries(notes), LWM_SCHEMA, opts);
}

export function loadCorpus(includeExcluded = false, tagNamespaces: string[] = []): Corpus {
	applySchema(LWM_SCHEMA);
	const corpus = buildLwm(fixtureNotes(), { includeExcluded, tagNamespaces });
	const errors = applyGroups(corpus, lwmConfig().groups);
	if (errors.length) throw new Error(errors.join("\n"));
	return corpus;
}

/** Parse a markdown table into header and rows of cells (bold markers removed). */
export function parseMarkdownTable(md: string): { header: string[]; rows: string[][] } {
	const lines = md.split("\n").filter((l) => l.trim().startsWith("|"));
	const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim().replace(/\*\*/g, ""));
	return { header: cells(lines[0]), rows: lines.slice(2).map(cells) };
}
