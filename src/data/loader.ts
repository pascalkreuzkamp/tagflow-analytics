import type { Corpus, NoteMeta, Paper } from "../types";
import { NO_STATUS, READING_STATUSES, readStatusFromFrontmatter } from "../analysis/reading";
import {
	D14_KEYS,
	D6_KEYS,
	D9_CODES,
	EXTRACTION_VALUE_FIELDS,
	OTHER,
	d9Code,
	isInformative,
	isOtherValue,
} from "./fields";

export interface LoadOptions {
	includeExcluded: boolean;
	/** Allowed tag namespaces for the optional tag facet; empty = no tags. */
	tagNamespaces?: string[];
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

/** Collapse a raw value to its facet value. */
export function facetValue(field: string, value: string, allowed: Set<string> | undefined): string {
	if (field === "D9_measurement_levels") return d9Code(value) ?? OTHER;
	if (isOtherValue(value) && allowed) return OTHER;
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

function topicCode(topic: string): string {
	const m = /^([A-Z]\d+)\b/.exec(topic);
	return m ? m[1] : "";
}

function reportedKeys(obj: Obj, keys: string[]): string[] {
	const out: string[] = [];
	for (const k of keys) {
		const v = asStr(obj[k]);
		if (isInformative(v)) out.push(k);
	}
	for (const k of Object.keys(obj)) {
		if (!keys.includes(k) && isInformative(asStr(obj[k]))) out.push(k);
	}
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
 * Build the corpus from the parsed extraction JSON and the note metadata.
 * Pure: never mutates the input.
 */
export function buildCorpus(json: unknown, notes: NoteMeta[], opts: LoadOptions): Corpus {
	const root = asObj(json);
	const meta = asObj(root.metadata);
	const schema = asObj(asObj(meta.schema).allowed_values);
	const papersIn = Array.isArray(root.papers) ? root.papers : [];
	const warnings: string[] = [];
	if (!Array.isArray(root.papers)) warnings.push("extraction JSON has no papers array");

	const allowed: Record<string, Set<string>> = {};
	const order: Record<string, string[]> = {};
	for (const [field, vals] of Object.entries(schema)) {
		const list = toList(vals);
		allowed[field] = new Set(list);
		order[field] = field === "D9_measurement_levels" ? [...D9_CODES] : list;
	}
	order.D6_reported = [...D6_KEYS];
	order.D14_reported = [...D14_KEYS];
	order.inclusion = ["included", "excluded"];

	const noteByKey = new Map<string, NoteMeta>();
	for (const n of notes) {
		if (n.zoteroKey && !noteByKey.has(n.zoteroKey)) noteByKey.set(n.zoteroKey, n);
	}

	const papers: Paper[] = [];
	const byKey = new Map<string, Paper>();
	const seenOther = new Map<string, Set<string>>();

	for (const item of papersIn) {
		const p = asObj(item);
		const key = asStr(p.key);
		if (!key) {
			warnings.push("paper without key skipped");
			continue;
		}
		const included = p.included !== false;
		if (!included && !opts.includeExcluded) continue;
		if (byKey.has(key)) {
			warnings.push(`duplicate key ${key} skipped`);
			continue;
		}
		const manifest = asObj(p.manifest);
		const ex = asObj(p.extraction);
		const extracted = p.extraction !== null && p.extraction !== undefined && typeof p.extraction === "object";
		const note = noteByKey.get(key) ?? null;
		const title = asStr(ex.title) || asStr(manifest.title) || note?.title || key;
		const topic = asStr(manifest.cluster);

		const raw: Record<string, string[]> = {};
		const values: Record<string, string[]> = {};
		for (const field of EXTRACTION_VALUE_FIELDS) {
			const list = toList(ex[field]);
			raw[field] = list;
			const fv: string[] = [];
			for (const v of list) {
				const f = facetValue(field, v, allowed[field]);
				if (!fv.includes(f)) fv.push(f);
				if (allowed[field] && !allowed[field].has(v) && f !== OTHER && field !== "D9_measurement_levels") {
					const s = seenOther.get(field) ?? new Set<string>();
					s.add(v);
					seenOther.set(field, s);
				}
			}
			values[field] = fv;
		}
		const strength = stringRecord(ex.D6_strength);
		const statistics = stringRecord(ex.D14_statistics);
		raw.D6_reported = values.D6_reported = reportedKeys(asObj(ex.D6_strength), D6_KEYS);
		raw.D14_reported = values.D14_reported = reportedKeys(asObj(ex.D14_statistics), D14_KEYS);
		raw.topic = values.topic = topic ? [topic] : [];
		const reviewStatus = asStr(ex.review_status);
		raw.review_status = values.review_status = reviewStatus ? [reviewStatus] : [];
		const source = asStr(manifest.source);
		raw.source = values.source = source ? [source] : [];
		raw.inclusion = values.inclusion = [included ? "included" : "excluded"];
		raw.tags = values.tags = tagValues(note, opts.tagNamespaces ?? []);
		raw.reading = values.reading = [note?.readStatus ?? NO_STATUS];

		const date = note ? parseNoteDate(note.date, note.year) : { year: null, month: null };
		raw.year = values.year = date.year ? [String(date.year)] : [];
		raw.group = values.group = [];

		const match: Record<string, Set<string>> = {};
		for (const f of Object.keys(values)) match[f] = new Set([...raw[f], ...values[f]]);
		const code = topicCode(topic);
		if (code) match.topic.add(code);

		const evidence = stringRecord(ex.evidence);
		const keyFinding = asStr(ex.key_finding);
		const paper: Paper = {
			key,
			included,
			exclusionCriterion: asStr(p.exclusion_criterion) || null,
			extracted,
			title,
			shortName: shortName(title),
			topic,
			topicCode: code,
			axisFamily: code ? code[0] : "",
			venue: asStr(ex.venue) || note?.publication || "",
			reviewStatus,
			source,
			raw,
			values,
			match,
			strength,
			statistics,
			encoderSize: asStr(ex.D2_encoder_size),
			keyFinding,
			evidence,
			schemaGaps: asStr(ex.schema_gaps),
			note,
			year: date.year,
			month: date.month,
			searchText: [key, title, keyFinding, ...Object.values(evidence)].join("\n").toLowerCase(),
			readStatus: note?.readStatus ?? null,
			readStatusDate: note?.readStatusDate ?? null,
		};
		papers.push(paper);
		byKey.set(key, paper);
	}

	for (const [field, vals] of seenOther) {
		warnings.push(`${field}: values outside the schema kept as is: ${[...vals].join(", ")}`);
	}

	order.topic = [...new Set(papers.map((p) => p.topic).filter(Boolean))].sort();
	order.year = [...new Set(papers.map((p) => p.year).filter((y): y is number => y !== null))].sort().map(String);
	order.source = [...new Set(papers.map((p) => p.source).filter(Boolean))].sort();
	order.tags = [...new Set(papers.flatMap((p) => p.values.tags))].sort();
	const seenStatus = new Set(papers.map((p) => p.values.reading[0]));
	order.reading = [...READING_STATUSES, ...[...seenStatus].filter((s) => !READING_STATUSES.includes(s) && s !== NO_STATUS).sort(), NO_STATUS];

	return {
		papers,
		byKey,
		order,
		version: asStr(meta.version),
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
	return {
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
		tags: toList(fm.tags),
		...(() => {
			const r = readStatusFromFrontmatter(fm, readStatusField);
			return { readStatus: r.status, readStatusDate: r.date };
		})(),
	};
}
