import { readFileSync } from "fs";
import { join } from "path";
import { applyGroups } from "../src/data/query";
import { defaultConfig } from "../src/data/config";
import { buildCorpus, noteMetaFromFrontmatter } from "../src/data/loader";
import type { Corpus, NoteMeta } from "../src/types";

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

export function loadCorpus(includeExcluded = false, tagNamespaces: string[] = []): Corpus {
	const corpus = buildCorpus(fixtureJson(), fixtureNotes(), { includeExcluded, tagNamespaces });
	const errors = applyGroups(corpus, defaultConfig().groups);
	if (errors.length) throw new Error(errors.join("\n"));
	return corpus;
}

/** Parse a markdown table into header and rows of cells (bold markers removed). */
export function parseMarkdownTable(md: string): { header: string[]; rows: string[][] } {
	const lines = md.split("\n").filter((l) => l.trim().startsWith("|"));
	const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim().replace(/\*\*/g, ""));
	return { header: cells(lines[0]), rows: lines.slice(2).map(cells) };
}
