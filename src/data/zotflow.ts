/**
 * Reader for ZotFlow source notes: child notes between ZF_NOTE markers (the
 * TagFlow extraction block, screening notes), annotation callouts, and the
 * collection paths from the frontmatter. Read only; pure module.
 */
import { ExtractionRecord, LegacyEntry, NOTE_TITLE_PREFIX, parseExtractionBlock } from "./extraction";
import type { SourceEntry } from "./loader";
import type { NoteMeta } from "../types";
import type { Yaml } from "./project";

export interface NoteRegion {
	/** Zotero key of the child note. */
	key: string;
	/** Markdown between the markers. */
	text: string;
	/** First bold line or heading, e.g. "Volltext-Screening: include". */
	title: string;
	/** Line of the begin marker (0-based), to open the note at the right place. */
	line: number;
}

export interface Annotation {
	key: string;
	/** highlight, underline, note, text, image, ink. */
	type: string;
	color: string;
	page: string;
	/** obsidian://zotflow?… or a wikilink target; empty if none. */
	link: string;
	text: string;
	comment: string;
	tags: string[];
	line: number;
}

export interface Attachment {
	name: string;
	/** obsidian://zotflow?type=open-attachment… (opens ZotFlow's reader). */
	link: string;
}

export interface SourceNoteBody {
	regions: NoteRegion[];
	annotations: Annotation[];
	attachments: Attachment[];
}

export interface ExtractionNote {
	record: ExtractionRecord | null;
	/** Zotero key of the child note holding the block. */
	noteKey: string;
	line: number;
	errors: string[];
}

const REGION_RE = /<!-- ZF_NOTE_BEG_(\w+) -->\n?([\s\S]*?)\n?<!-- ZF_NOTE_END_\1 -->/g;
const CALLOUT_RE = /^> \[!zotflow-([a-z]+)-([^\]]*)\]\s*(.*)$/;

function lineAt(md: string, index: number): number {
	let n = 0;
	for (let i = 0; i < index; i++) if (md.charCodeAt(i) === 10) n++;
	return n;
}

/** Drop ZotFlow's meta comment (<!-- ZF_NOTE_META … -->) at the start of a region. */
function stripMeta(text: string): string {
	return text.replace(/^\s*<!-- ZF_NOTE_META[^\n]*-->\n?/, "");
}

function titleOf(text: string): string {
	for (const l of text.split("\n")) {
		const t = l.trim();
		if (!t || /^<!--.*-->$/.test(t)) continue;
		const m = /^(?:#+\s*)?(?:\*\*|__)?(.*?)(?:\*\*|__)?$/.exec(t);
		return (m ? m[1] : t).trim();
	}
	return "";
}

function linkOf(head: string): { link: string; page: string } {
	const md = /\[([^\]]*)\]\(([^)]*)\)/.exec(head);
	const wiki = /\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/.exec(head);
	const label = md ? md[1] : wiki ? wiki[2] ?? wiki[1] : head;
	const page = /p\.\s*([^\s,\]]+)/.exec(label)?.[1] ?? "";
	return { link: md ? md[2] : wiki ? wiki[1] : "", page };
}

/** Child-note regions and annotations of a ZotFlow note. */
export function parseSourceNoteBody(md: string): SourceNoteBody {
	const regions: NoteRegion[] = [];
	for (const m of md.matchAll(REGION_RE)) {
		const text = stripMeta(m[2]);
		regions.push({ key: m[1], text, title: titleOf(text), line: lineAt(md, m.index ?? 0) });
	}
	const annotations: Annotation[] = [];
	const lines = md.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const h = CALLOUT_RE.exec(lines[i]);
		if (!h) continue;
		const start = i;
		const { link, page } = linkOf(h[3]);
		const quote: string[] = [];
		const comment: string[] = [];
		const tags: string[] = [];
		let key = "";
		let inComment = false;
		for (i = i + 1; i < lines.length; i++) {
			const l = lines[i];
			const k = /^\^(\w+)\s*$/.exec(l);
			if (k) {
				key = k[1];
				break;
			}
			if (!l.startsWith(">")) {
				i--;
				break;
			}
			const body = l.replace(/^>\s?/, "");
			if (/^<!-- ZF_ANNO_BEG_/.test(body)) {
				inComment = true;
				continue;
			}
			if (/^<!-- ZF_ANNO_END_/.test(body)) {
				inComment = false;
				continue;
			}
			if (inComment) comment.push(body);
			else if (body.startsWith(">")) quote.push(body.replace(/^>\s?/, ""));
			else if (/^\s*#\S/.test(body) && body.trim().split(/\s+/).every((t) => t.startsWith("#"))) tags.push(...body.trim().split(/\s+/).map((t) => t.slice(1)));
			else if (body.trim()) comment.push(body);
		}
		const keyFromLink = /[?&]key=(\w+)/.exec(link)?.[1] ?? /annotationID%22%3A%22(\w+)%22/.exec(link)?.[1] ?? "";
		annotations.push({
			key: key || keyFromLink,
			type: h[1],
			color: h[2],
			page,
			link,
			text: quote.join("\n").trim(),
			comment: comment.join("\n").trim(),
			tags,
			line: start,
		});
	}
	const attachments: Attachment[] = [];
	for (const m of md.matchAll(/^- \[([^\]]+)\]\((obsidian:\/\/zotflow\?type=open-attachment[^)]*)\)/gm)) attachments.push({ name: m[1], link: m[2] });
	return { regions, annotations, attachments };
}

/**
 * YAML text of a child note: a fenced block (any or no language), else an
 * indented code block, else everything after the title line.
 */
export function yamlBlockOf(text: string): string | null {
	const fenced = /^(```|~~~)[^\n]*\n([\s\S]*?)^\1/m.exec(text);
	if (fenced) return fenced[2];
	const lines = text.split("\n");
	const first = lines.findIndex((l) => l.trim() !== "");
	const rest = lines.slice(first + 1);
	const indented = rest.filter((l) => l.trim() !== "");
	if (indented.length && indented.every((l) => /^( {4}|\t)/.test(l))) return rest.map((l) => l.replace(/^( {4}|\t)/, "")).join("\n");
	const plain = rest.join("\n").trim();
	return plain ? plain : null;
}

/** The TagFlow extraction block of a project inside the note regions, or null. */
export function findExtraction(body: SourceNoteBody, project: string, yaml: Yaml): ExtractionNote | null {
	const wanted = (NOTE_TITLE_PREFIX + project).toLowerCase();
	const all = body.regions.filter((r) => r.title.toLowerCase() === wanted);
	const dupNote = all.length > 1 ? [`${all.length} extraction notes (${all.map((r) => r.key).join(", ")}), using ${all[0].key}`] : [];
	for (const r of all) {
		const block = yamlBlockOf(r.text);
		if (block === null) return { record: null, noteKey: r.key, line: r.line, errors: ["extraction note without YAML block"] };
		let raw: unknown;
		try {
			raw = yaml.parse(block);
		} catch (e) {
			return { record: null, noteKey: r.key, line: r.line, errors: [`YAML: ${e instanceof Error ? e.message : String(e)}`] };
		}
		const { record, errors } = parseExtractionBlock(raw);
		return { record, noteKey: r.key, line: r.line, errors: [...dupNote, ...errors] };
	}
	return null;
}

/** Screening and other child notes (everything except TagFlow blocks). */
export function otherRegions(body: SourceNoteBody): NoteRegion[] {
	return body.regions.filter((r) => !r.title.startsWith(NOTE_TITLE_PREFIX));
}

/**
 * Collection membership from ZotFlow's item paths ("<Library>/<a>/<b>/").
 * Returns null if the paper is not in the collection, else the name of the
 * direct subcollection ("" when only in the collection itself).
 */
export function membership(paths: string[], collection: string): string | null {
	const want = collection.replace(/^\/+|\/+$/g, "");
	if (!want) return "";
	let found: string | null = null;
	for (const p of paths) {
		const parts = p.split("/").filter(Boolean).slice(1);
		const rest = parts.join("/");
		if (rest === want) found = found ?? "";
		else if (rest.startsWith(want + "/")) {
			const sub = rest.slice(want.length + 1).split("/")[0];
			if (!found) found = sub;
		}
	}
	return found;
}

/** Collection paths without the library part ("Lib/a/b/" → "a/b"), as the project note writes them. */
export function collectionPathsOf(paths: string[]): string[] {
	return paths.map((p) => p.split("/").filter(Boolean).slice(1).join("/")).filter(Boolean);
}

/**
 * Message for a project collection no note is in (renamed or moved in
 * Zotero), naming the collections that do exist next to it. Null if fine.
 */
export function missingCollectionHint(collection: string, seen: Set<string>, what = "collection"): string | null {
	const want = collection.replace(/^\/+|\/+$/g, "");
	if (!want || seen.size === 0 || seen.has(want)) return null;
	const parent = want.includes("/") ? want.slice(0, want.lastIndexOf("/")) : "";
	const siblings = [...seen].filter((s) => (parent ? s.startsWith(parent + "/") && !s.slice(parent.length + 1).includes("/") : !s.includes("/"))).sort();
	const there = siblings.length ? ` Collections in "${parent || "the library"}": ${siblings.join(", ")}.` : "";
	return `No ZotFlow note is in the ${what} "${want}".${there} If it was renamed in Zotero, TagFlow follows it by its key when network access is on; otherwise change it in the project note.`;
}

/** A ZotFlow note with its parsed body. */
export interface ParsedNote {
	meta: NoteMeta;
	body: SourceNoteBody;
	extraction: ExtractionNote | null;
}

export interface AssembleOptions {
	/** Collection path of the project; "" = every note counts. */
	collection: string;
	/** Use the direct subcollection as topic. */
	subcollectionTopic: boolean;
	/** Context collections (label → path); their papers come without extraction. */
	context?: { label: string; collection: string }[];
}

/**
 * Papers of a project from the notes, with the legacy JSON as fallback for
 * papers whose note has no extraction block yet. Membership: the project
 * collection if the note carries collection paths, else "has a legacy entry
 * or an extraction block".
 */
export function assembleEntries(notes: ParsedNote[], legacy: LegacyEntry[], opts: AssembleOptions): { entries: SourceEntry[]; problems: string[] } {
	const problems: string[] = [];
	const legacyByKey = new Map(legacy.map((e) => [e.key, e]));
	const entries: SourceEntry[] = [];
	const seen = new Set<string>();
	for (const n of notes) {
		const key = n.meta.zoteroKey;
		if (seen.has(key)) continue;
		const leg = legacyByKey.get(key);
		const sub = n.meta.collections && opts.collection ? membership(n.meta.collections, opts.collection) : undefined;
		if (sub === null) {
			const ctx = (opts.context ?? []).find((c) => n.meta.collections && membership(n.meta.collections, c.collection) !== null);
			if (ctx) {
				entries.push({ key, note: n.meta, record: null, topic: "", context: ctx.label });
				seen.add(key);
			}
			continue;
		}
		const record = n.extraction?.record ?? leg?.record ?? null;
		if (sub === undefined && !n.extraction?.record && !leg) continue;
		if (n.extraction?.errors.length) problems.push(...n.extraction.errors.map((e) => `${key}: ${e}`));
		const topic = opts.subcollectionTopic && sub ? sub : leg?.topic ?? "";
		entries.push({ key, note: n.meta, record, topic });
		seen.add(key);
	}
	for (const e of legacy) {
		if (seen.has(e.key)) continue;
		entries.push({ key: e.key, note: null, record: e.record, topic: e.topic });
		seen.add(e.key);
	}
	return { entries, problems };
}
