/**
 * HTML of the TagFlow child note in Zotero. ZotFlow turns it into Markdown
 * ("**TagFlow · <project>**" plus a code block), which zotflow.ts reads.
 * Pure module.
 */
import { ExtractionRecord, NOTE_TITLE_PREFIX, extractionToObject } from "../data/extraction";
import type { Yaml } from "../data/project";
import type { ProjectSchema } from "../data/schema";

export function escapeHtml(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function extractionYaml(record: ExtractionRecord, schema: ProjectSchema, yaml: Yaml): string {
	const s = yaml.stringify(extractionToObject(record, schema));
	return s.endsWith("\n") ? s : s + "\n";
}

export function extractionNoteHtml(project: string, record: ExtractionRecord, schema: ProjectSchema, yaml: Yaml): string {
	return (
		`<div data-schema-version="9"><p><strong>${escapeHtml(NOTE_TITLE_PREFIX + project)}</strong></p>\n` +
		`<pre>${escapeHtml(extractionYaml(record, schema, yaml))}</pre></div>`
	);
}

export function chunks<T>(list: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
	return out;
}

/** "group:123" → "groups/123", "user:45" → "users/45". */
export function libraryPrefix(library: string): string | null {
	const m = /^(group|user):(\d+)$/.exec(library.trim());
	return m ? `${m[1]}s/${m[2]}` : null;
}

import type { LegacyEntry } from "../data/extraction";

export interface ImportPlan {
	/** Papers to write: extracted in the JSON, included, with a ZotFlow note, no extraction note yet. */
	todo: LegacyEntry[];
	alreadyInZotero: string[];
	excluded: string[];
	withoutNote: string[];
	notExtracted: string[];
}

export function planImport(legacy: LegacyEntry[], hasNote: (key: string) => boolean, hasExtractionNote: (key: string) => boolean): ImportPlan {
	const plan: ImportPlan = { todo: [], alreadyInZotero: [], excluded: [], withoutNote: [], notExtracted: [] };
	for (const e of legacy) {
		if (!e.record.included) plan.excluded.push(e.key);
		else if (e.record.schemaVersion === null) plan.notExtracted.push(e.key);
		else if (hasExtractionNote(e.key)) plan.alreadyInZotero.push(e.key);
		else if (!hasNote(e.key)) plan.withoutNote.push(e.key);
		else plan.todo.push(e);
	}
	return plan;
}

/** YAML text inside the <pre> of a TagFlow note's HTML (as stored in Zotero), or null. */
export function yamlFromNoteHtml(html: string): string | null {
	const m = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(html);
	if (!m) return null;
	return m[1]
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&");
}
