/**
 * Extraction block: the YAML content of the child note
 * "TagFlow · <project>" of a Zotero item. Also converts the legacy
 * extraction_all.json into blocks and infers a schema from it. Pure module.
 */
import { ProjectSchema, SchemaField, makeField } from "./schema";
import { AiScreening, aiScreeningToObject, parseAiScreening } from "./aiScreening";

export const NOTE_TITLE_PREFIX = "TagFlow · ";

/** Reserved keys of a block; every other key is a field value. */
export const RESERVED_KEYS = ["project", "schema_version", "extracted", "included", "exclusion_criterion", "evidence", "ai_screening"];

export interface ExtractionRecord {
	project: string;
	schemaVersion: number | null;
	extracted: string;
	included: boolean;
	exclusionCriterion: string | null;
	/** Field id → raw value (string, list or object) as written. */
	values: Record<string, unknown>;
	evidence: Record<string, string>;
	/** AI style screening (external script), null if none. */
	aiScreening?: AiScreening | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

export function parseExtractionBlock(raw: unknown): { record: ExtractionRecord | null; errors: string[] } {
	if (!isObj(raw)) return { record: null, errors: ["extraction block is not a YAML map"] };
	const errors: string[] = [];
	const values: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(raw)) if (!RESERVED_KEYS.includes(k)) values[k] = v;
	const evidence: Record<string, string> = {};
	if (isObj(raw.evidence)) {
		for (const [k, v] of Object.entries(raw.evidence)) if (str(v)) evidence[k] = str(v);
	} else if (raw.evidence !== undefined && raw.evidence !== null) errors.push("evidence must be a map");
	const sv = Number(raw.schema_version);
	return {
		record: {
			project: str(raw.project),
			schemaVersion: raw.schema_version === undefined || !Number.isFinite(sv) ? null : sv,
			extracted: str(raw.extracted),
			included: raw.included !== false,
			exclusionCriterion: str(raw.exclusion_criterion) || null,
			values,
			evidence,
			aiScreening: parseAiScreening(raw.ai_screening),
		},
		errors,
	};
}

/** Plain object for the YAML block, fields in schema order. */
export function extractionToObject(r: ExtractionRecord, schema?: ProjectSchema): Obj {
	const o: Obj = { project: r.project };
	if (r.schemaVersion !== null) o.schema_version = r.schemaVersion;
	if (r.extracted) o.extracted = r.extracted;
	o.included = r.included;
	if (r.exclusionCriterion) o.exclusion_criterion = r.exclusionCriterion;
	const order = schema ? schema.fields.map((f) => f.id) : [];
	for (const k of [...order.filter((k) => k in r.values), ...Object.keys(r.values).filter((k) => !order.includes(k))]) {
		o[k] = r.values[k];
	}
	if (Object.keys(r.evidence).length) o.evidence = { ...r.evidence };
	if (r.aiScreening) o.ai_screening = aiScreeningToObject(r.aiScreening);
	return o;
}

/* ---------- legacy extraction_all.json ---------- */

export interface LegacyEntry {
	key: string;
	/** manifest.cluster: becomes the subcollection. */
	topic: string;
	record: ExtractionRecord;
}

/** Keys of the legacy extraction object that are not fields. */
const LEGACY_SKIP = new Set(["key", "evidence"]);

/** Convert extraction_all.json papers into extraction blocks (manifest.source becomes field `source`). */
export function legacyEntries(json: unknown, project: string, schemaVersion = 1): LegacyEntry[] {
	const root = isObj(json) ? json : {};
	const papers = Array.isArray(root.papers) ? root.papers : [];
	const out: LegacyEntry[] = [];
	for (const item of papers) {
		if (!isObj(item) || !str(item.key)) continue;
		const ex = isObj(item.extraction) ? item.extraction : null;
		const manifest = isObj(item.manifest) ? item.manifest : {};
		const values: Record<string, unknown> = {};
		if (ex) for (const [k, v] of Object.entries(ex)) if (!LEGACY_SKIP.has(k)) values[k] = v;
		if (str(manifest.source)) values.source = str(manifest.source);
		if (!ex && str(manifest.title)) values.title = str(manifest.title);
		const evidence: Record<string, string> = {};
		if (ex && isObj(ex.evidence)) for (const [k, v] of Object.entries(ex.evidence)) if (str(v)) evidence[k] = str(v);
		out.push({
			key: str(item.key),
			topic: str(manifest.cluster),
			record: {
				project,
				schemaVersion: ex ? schemaVersion : null,
				extracted: "",
				included: item.included !== false,
				exclusionCriterion: str(item.exclusion_criterion) || null,
				values,
				evidence,
				aiScreening: parseAiScreening(item.ai_style_signals ?? item.ai_screening),
			},
		});
	}
	return out;
}

/**
 * Schema inferred from a legacy extraction JSON: allowed values from
 * metadata.schema.allowed_values, types from the data. Labels are the ids;
 * short codes are the id prefix before "_" where unique.
 */
export function inferLegacySchema(json: unknown): ProjectSchema {
	const root = isObj(json) ? json : {};
	const meta = isObj(root.metadata) ? root.metadata : {};
	const sch = isObj(meta.schema) ? meta.schema : {};
	const allowed = isObj(sch.allowed_values) ? sch.allowed_values : {};
	const required = Array.isArray(sch.required_fields) ? sch.required_fields.map(str) : [];
	const papers = (Array.isArray(root.papers) ? root.papers : []).map((p) => (isObj(p) && isObj(p.extraction) ? p.extraction : {}));
	const ids = [...required, ...Object.keys(allowed).filter((k) => !required.includes(k))];
	for (const p of papers) for (const k of Object.keys(p)) if (!ids.includes(k)) ids.push(k);
	const fields: SchemaField[] = [];
	const prefixes = new Map<string, number>();
	for (const id of ids) {
		const pre = id.split("_")[0];
		prefixes.set(pre, (prefixes.get(pre) ?? 0) + 1);
	}
	for (const id of ids) {
		if (LEGACY_SKIP.has(id)) continue;
		const sample = papers.map((p) => p[id]).filter((v) => v !== undefined && v !== null);
		const isList = sample.some(Array.isArray);
		const isObject = sample.some(isObj);
		const values = Array.isArray(allowed[id]) ? (allowed[id] as unknown[]).map(str) : [];
		const type = isObject ? "object" : values.length || isList ? (isList ? "multi" : "single") : "text";
		const keys = isObject
			? [...new Set(sample.filter(isObj).flatMap((o) => Object.keys(o)))].map((k) => ({ key: k, label: k }))
			: [];
		const pre = id.split("_")[0];
		const short = (prefixes.get(pre) ?? 0) === 1 && pre !== id && /^[A-Z]\d*$/.test(pre) ? pre : id;
		fields.push(makeField(id, { short, label: id, type, values, keys, facet: type !== "text" && (values.length > 0 || type === "object") }));
	}
	fields.push(makeField("source", { label: "Source", type: "single", role: "source", evidence: false }));
	const role = (id: string, r: SchemaField["role"]) => {
		const f = fields.find((x) => x.id === id);
		if (f) f.role = r;
	};
	role("title", "title");
	role("venue", "venue");
	role("key_finding", "key_finding");
	role("review_status", "status");
	role("schema_gaps", "comment");
	return { version: 1, fields };
}

/** JSON with sorted keys, for comparing records independent of key order. */
export function stableJson(v: unknown): string {
	if (Array.isArray(v)) return "[" + v.map(stableJson).join(",") + "]";
	if (v && typeof v === "object") {
		return "{" + Object.keys(v as Obj).sort().map((k) => JSON.stringify(k) + ":" + stableJson((v as Obj)[k])).join(",") + "}";
	}
	return JSON.stringify(v ?? null);
}

export function sameRecord(a: ExtractionRecord, b: ExtractionRecord): boolean {
	const norm = (r: ExtractionRecord) => ({ ...r, aiScreening: r.aiScreening ?? null });
	return stableJson(norm(a)) === stableJson(norm(b));
}
