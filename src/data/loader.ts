import type { Corpus, NoteMeta, Paper } from "../types";
import { NO_STATUS, READING_STATUSES, readStatusFromFrontmatter } from "../analysis/reading";
import { OTHER, isInformative, isOtherValue } from "./fields";
import type { ExtractionRecord } from "./extraction";
import { AI_FIELD, AI_LEVELS, AI_NONE } from "./aiScreening";
import { VENUE_TYPES, VENUE_TYPE_FIELD, venueType } from "./venueType";
import { ProjectSchema, SchemaField, codeOf, fieldRole } from "./schema";

export interface LoadOptions {
	includeExcluded: boolean;
	/** Allowed tag namespaces for the optional tag facet; empty = no tags. */
	tagNamespaces?: string[];
}

/** One paper as delivered by the notes: Zotero key, note, extraction block and topic (subcollection). */
export interface SourceEntry {
	key: string;
	note: NoteMeta | null;
	record: ExtractionRecord | null;
	topic: string;
	/** Label of the context collection for papers outside the corpus (reviews, foundations …). */
	context?: string;
}

type Obj = Record<string, unknown>;

function asObj(v: unknown): Obj {
	return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
}

function asStr(v: unknown): string {
	if (v === null || v === undefined) return "";
	return typeof v === "string" ? v.trim() : String(v).trim();
}

/** Normalise list or scalar to string[] without empty entries. */
export function toList(v: unknown): string[] {
	if (v === null || v === undefined) return [];
	const arr = Array.isArray(v) ? v : [v];
	const out: string[] = [];
	for (const x of arr) {
		const s = asStr(x);
		if (s !== "" && !out.includes(s)) out.push(s);
	}
	return out;
}

/** Collapse a raw value to its facet value (prefix code, "other: …" → other). */
export function facetValue(field: SchemaField, value: string): string {
	if (field.codes.length) return codeOf(field, value) ?? OTHER;
	if (isOtherValue(value) && field.values.length) return OTHER;
	return value;
}

const MONTHS: Record<string, number> = {
	jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
	januar: 1, februar: 2, märz: 3, mai: 5, juni: 6, juli: 7, okt: 10, dez: 12,
};

/** Parse a note date ("2026-11-09", "2026-11", "2026", "November 2026" …). */
export function parseNoteDate(date: string, year: unknown): { year: number | null; month: string | null } {
	const d = date.trim();
	let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?/.exec(d);
	if (m) {
		const mo = Number(m[2]);
		return { year: Number(m[1]), month: mo >= 1 && mo <= 12 ? `${m[1]}-${String(mo).padStart(2, "0")}` : null };
	}
	m = /^(\d{1,2})\/(\d{4})$/.exec(d);
	if (m) return { year: Number(m[2]), month: `${m[2]}-${m[1].padStart(2, "0")}` };
	const ym = /(\d{4})/.exec(d);
	const y = ym ? Number(ym[1]) : Number(year) || null;
	if (y) {
		const word = /([A-Za-zäÄ]{3,})/.exec(d);
		if (word) {
			const w = word[1].toLowerCase();
			const mo = MONTHS[w] ?? MONTHS[w.slice(0, 3)];
			if (mo) return { year: y, month: `${y}-${String(mo).padStart(2, "0")}` };
		}
		return { year: y, month: null };
	}
	return { year: null, month: null };
}

/** Name before the colon if short (e.g. "SOAR", "WM-Quant"), else a shortened title. */
export function shortName(title: string): string {
	const t = title.trim();
	const i = t.indexOf(":");
	if (i > 0 && i <= 25) return t.slice(0, i).trim();
	if (t.length <= 40) return t;
	const cut = t.slice(0, 40);
	const sp = cut.lastIndexOf(" ");
	return (sp > 20 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, "") + " …";
}

/** Code of a topic: "E1" for "E1 Kompression …", else the topic itself. */
export function topicCode(topic: string): string {
	const m = /^([A-Z]\d+)\b/.exec(topic);
	return m ? m[1] : topic;
}

function reportedKeys(obj: Obj, keys: string[]): string[] {
	const out: string[] = [];
	for (const k of keys) if (isInformative(asStr(obj[k]))) out.push(k);
	for (const k of Object.keys(obj)) if (!keys.includes(k) && isInformative(asStr(obj[k]))) out.push(k);
	return out;
}

function tagValues(note: NoteMeta | null, namespaces: string[]): string[] {
	if (!note || namespaces.length === 0) return [];
	const allowed = new Set(namespaces.map((n) => n.toLowerCase()));
	const out: string[] = [];
	for (const t of note.tags) {
		const s = t.replace(/^#/, "").trim();
		const i = s.indexOf("/");
		if (i <= 0) continue;
		if (allowed.has(s.slice(0, i).toLowerCase()) && !out.includes(s)) out.push(s);
	}
	return out;
}

function stringRecord(v: unknown): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, x] of Object.entries(asObj(v))) out[k] = asStr(x);
	return out;
}

/**
 * Build the corpus from the papers of a project and its schema.
 * Pure: never mutates the input.
 */
export function buildProjectCorpus(entries: SourceEntry[], schema: ProjectSchema, opts: LoadOptions, version = ""): Corpus {
	const warnings: string[] = [];
	const order: Record<string, string[]> = {};
	const allowed: Record<string, Set<string>> = {};
	for (const f of schema.fields) {
		allowed[f.id] = new Set(f.values);
		order[f.id] = f.codes.length ? f.codes.map((c) => c.code) : f.type === "object" ? f.keys.map((k) => k.key) : [...f.values];
	}
	order.inclusion = ["included", "excluded", ...new Set(entries.map((e) => e.context ?? "").filter(Boolean))];
	const roleId = (r: Parameters<typeof fieldRole>[1]) => fieldRole(schema, r)?.id;
	const titleId = roleId("title");
	const venueId = roleId("venue");
	const findingId = roleId("key_finding");
	const statusId = roleId("status");
	const commentId = roleId("comment");
	const sourceId = roleId("source");

	const papers: Paper[] = [];
	const byKey = new Map<string, Paper>();
	const seenOther = new Map<string, Set<string>>();

	for (const e of entries) {
		const key = e.key;
		if (!key) {
			warnings.push("paper without key skipped");
			continue;
		}
		const rec = e.record;
		const included = e.context ? false : rec ? rec.included : true;
		if (!included && !opts.includeExcluded) continue;
		if (byKey.has(key)) {
			warnings.push(`duplicate key ${key} skipped`);
			continue;
		}
		const ex = rec?.values ?? {};
		const extracted = !!rec && rec.schemaVersion !== null;
		const note = e.note;
		const topic = e.topic;

		const raw: Record<string, string[]> = {};
		const values: Record<string, string[]> = {};
		const objects: Record<string, Record<string, string>> = {};
		const text: Record<string, string> = {};
		for (const f of schema.fields) {
			if (f.type === "object") {
				const o = asObj(ex[f.id]);
				objects[f.id] = stringRecord(o);
				raw[f.id] = values[f.id] = reportedKeys(o, f.keys.map((k) => k.key));
				continue;
			}
			if (f.type === "text" || f.type === "number") {
				const v = ex[f.id];
				text[f.id] = Array.isArray(v) ? toList(v).join("; ") : asStr(v);
				continue;
			}
			const list = toList(ex[f.id]).map((v) => f.aliases[v] ?? v);
			raw[f.id] = [...new Set(list)];
			const fv: string[] = [];
			for (const v of raw[f.id]) {
				const x = facetValue(f, v);
				if (!fv.includes(x)) fv.push(x);
				if (allowed[f.id].size && !allowed[f.id].has(v) && x !== OTHER && !f.codes.length) {
					const s = seenOther.get(f.id) ?? new Set<string>();
					s.add(v);
					seenOther.set(f.id, s);
				}
			}
			values[f.id] = fv;
		}
		raw.topic = values.topic = topic ? [topic] : [];
		raw.inclusion = values.inclusion = [e.context ?? (included ? "included" : "excluded")];
		raw.tags = values.tags = tagValues(note, opts.tagNamespaces ?? []);
		raw.reading = values.reading = [note?.readStatus ?? NO_STATUS];
		raw.favorite = values.favorite = [];
		const ai = rec?.aiScreening ?? null;
		raw[AI_FIELD] = values[AI_FIELD] = [ai ? ai.level : AI_NONE];

		const date = note ? parseNoteDate(note.date, note.year) : { year: null, month: null };
		raw.year = values.year = date.year ? [String(date.year)] : [];
		raw.group = values.group = [];

		const match: Record<string, Set<string>> = {};
		for (const f of Object.keys(values)) match[f] = new Set([...raw[f], ...values[f]]);
		const code = topicCode(topic);
		if (code) match.topic.add(code);

		const one = (id: string | undefined) => (id ? text[id] || (raw[id] ?? [])[0] || "" : "");
		raw[VENUE_TYPE_FIELD] = values[VENUE_TYPE_FIELD] = [
			venueType({ venue: one(venueId), publication: note?.publication, itemType: note?.itemType, reviewStatus: one(statusId) }),
		];
		match[VENUE_TYPE_FIELD] = new Set(values[VENUE_TYPE_FIELD]);
		const title = one(titleId) || note?.title || key;
		const keyFinding = one(findingId);
		const evidence = { ...(rec?.evidence ?? {}) };
		const paper: Paper = {
			key,
			included,
			context: e.context ?? null,
			exclusionCriterion: rec?.exclusionCriterion ?? null,
			extracted,
			title,
			shortName: shortName(title),
			topic,
			topicCode: code,
			topicIndex: -1,
			axisFamily: /^[A-Z]\d+$/.test(code) ? code[0] : "",
			venue: one(venueId) || note?.publication || "",
			reviewStatus: one(statusId),
			source: one(sourceId),
			comment: one(commentId),
			raw,
			values,
			match,
			objects,
			text,
			keyFinding,
			evidence,
			note,
			year: date.year,
			month: date.month,
			searchText: [key, title, keyFinding, ...Object.values(evidence)].join("\n").toLowerCase(),
			readStatus: note?.readStatus ?? null,
			readStatusDate: note?.readStatusDate ?? null,
			ai,
		};
		papers.push(paper);
		byKey.set(key, paper);
	}

	for (const [field, vals] of seenOther) {
		warnings.push(`${field}: values outside the schema kept as is: ${[...vals].join(", ")}`);
	}

	order.topic = [...new Set(papers.map((p) => p.topic).filter(Boolean))].sort();
	const topicIdx = new Map(order.topic.map((t, i) => [t, i]));
	for (const p of papers) p.topicIndex = topicIdx.get(p.topic) ?? -1;
	order.year = [...new Set(papers.map((p) => p.year).filter((y): y is number => y !== null))].sort().map(String);
	if (sourceId && !order[sourceId]?.length) order[sourceId] = [...new Set(papers.map((p) => p.source).filter(Boolean))].sort();
	order.tags = [...new Set(papers.flatMap((p) => p.values.tags))].sort();
	const seenStatus = new Set(papers.map((p) => p.values.reading[0]));
	const seenAi = new Set(papers.map((p) => p.values[AI_FIELD][0]));
	order[VENUE_TYPE_FIELD] = VENUE_TYPES.filter((t) => papers.some((p) => p.values[VENUE_TYPE_FIELD][0] === t));
	order[AI_FIELD] = [...AI_LEVELS, ...[...seenAi].filter((l) => !AI_LEVELS.includes(l) && l !== AI_NONE).sort(), AI_NONE];
	order.reading = [...READING_STATUSES, ...[...seenStatus].filter((s) => !READING_STATUSES.includes(s) && s !== NO_STATUS).sort(), NO_STATUS];

	return {
		papers,
		byKey,
		order,
		version,
		withoutNote: papers.filter((p) => !p.note).map((p) => p.key),
		warnings,
	};
}

/** Read note metadata from a frontmatter object (as given by Obsidian's metadataCache). */
export function noteMetaFromFrontmatter(path: string, fm: Record<string, unknown> | undefined, readStatusField = "Read_Status"): NoteMeta | null {
	if (!fm) return null;
	const zoteroKey = asStr(fm["zotero-key"]);
	if (!zoteroKey) return null;
	const y = Number(fm.year);
	const lib = Number(fm["library-id"]);
	return {
		libraryId: Number.isFinite(lib) ? lib : 0,
		collections: Array.isArray(fm.collections) ? toList(fm.collections) : null,
		path,
		zoteroKey,
		citationKey: asStr(fm.citationKey),
		title: asStr(fm.title),
		creators: toList(fm.creators),
		date: asStr(fm.date),
		year: Number.isFinite(y) && y > 0 ? y : null,
		doi: asStr(fm.doi),
		url: asStr(fm.url),
		publication: asStr(fm.publication),
		itemType: asStr(fm.itemType),
		tags: toList(fm.tags),
		...(() => {
			const r = readStatusFromFrontmatter(fm, readStatusField);
			return { readStatus: r.status, readStatusDate: r.date };
		})(),
	};
}
