/**
 * Checks of extraction blocks against the project schema, and reading of
 * YAML answers pasted from an LLM. Pure module; the YAML parser is injected.
 */
import { ExtractionRecord, RESERVED_KEYS, parseExtractionBlock } from "./extraction";
import type { Project, Yaml } from "./project";
import { ProjectSchema, SchemaField, codeOf } from "./schema";

export type IssueLevel = "error" | "warning";

export interface Issue {
	level: IssueLevel;
	/** Field id, or null for the block as a whole. */
	field: string | null;
	/** Short kind for counting, e.g. "value", "evidence". */
	kind: "parse" | "project" | "version" | "unknown" | "missing" | "type" | "value" | "key" | "evidence" | "exclusion";
	message: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

function isEmpty(v: unknown): boolean {
	return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (isObj(v) && Object.keys(v).length === 0);
}

const isOther = (v: string) => /^other\s*:/i.test(v);

/** True if a categorical value is allowed: listed, a no-information value, "other: …", a known code or an alias. */
export function allowedValue(f: SchemaField, v: string): boolean {
	const x = f.aliases[v] ?? v;
	if (!f.values.length && !f.codes.length) return true;
	return f.values.includes(x) || f.nulls.includes(x) || isOther(x) || (f.codes.length > 0 && codeOf(f, x) !== null);
}

/** True if the value carries information (not empty, not only no-information values). */
function informative(f: SchemaField, v: unknown): boolean {
	if (isEmpty(v)) return false;
	const list = Array.isArray(v) ? v.map(str) : isObj(v) ? Object.values(v).map(str) : [str(v)];
	return list.some((x) => x && !f.nulls.includes(x));
}

export interface ValidateOptions {
	/** Codes of the exclusion and inclusion criteria; empty = not checked. */
	criteria?: string[];
	/** Report fields the prompt asks for but the block lacks (default true). */
	missing?: boolean;
}

export function validateRecord(r: ExtractionRecord, project: Pick<Project, "name" | "schema">, opts: ValidateOptions = {}): Issue[] {
	const issues: Issue[] = [];
	const add = (level: IssueLevel, kind: Issue["kind"], field: string | null, message: string) => issues.push({ level, kind, field, message });
	const schema: ProjectSchema = project.schema;
	if (r.project && r.project !== project.name) add("warning", "project", null, `project "${r.project}" instead of "${project.name}"`);
	if (r.schemaVersion === null) add("error", "version", null, "schema_version missing");
	else if (r.schemaVersion < schema.version) add("warning", "version", null, `schema version ${r.schemaVersion}, current ${schema.version}`);
	else if (r.schemaVersion > schema.version) add("warning", "version", null, `schema version ${r.schemaVersion} is newer than the project (${schema.version})`);
	if (!r.included && !r.exclusionCriterion) add("warning", "exclusion", null, "excluded without exclusion criterion");
	if (!r.included && r.exclusionCriterion && opts.criteria?.length) {
		const code = r.exclusionCriterion.split(/[\s:,(]/)[0];
		if (!opts.criteria.includes(code)) add("warning", "exclusion", null, `unknown exclusion criterion "${r.exclusionCriterion}"`);
	}

	const byId = new Map(schema.fields.map((f) => [f.id, f]));
	for (const k of Object.keys(r.values)) {
		if (!byId.has(k) && !RESERVED_KEYS.includes(k)) add("warning", "unknown", k, `field ${k} is not in the schema`);
	}
	for (const k of Object.keys(r.evidence)) {
		if (!byId.has(k) && k !== "key" && !(k in r.values)) add("warning", "unknown", k, `evidence for unknown field ${k}`);
	}

	for (const f of schema.fields) {
		const v = r.values[f.id];
		if (isEmpty(v)) {
			if (r.included && f.ask && opts.missing !== false) add("warning", "missing", f.id, `${f.short}: missing`);
			continue;
		}
		switch (f.type) {
			case "single": {
				if (Array.isArray(v)) {
					if (v.length > 1) add("error", "type", f.id, `${f.short}: one value allowed, ${v.length} given`);
					else if (v.length === 1 && !allowedValue(f, str(v[0]))) add("warning", "value", f.id, `${f.short}: "${str(v[0])}" not in the schema`);
					break;
				}
				if (isObj(v)) {
					add("error", "type", f.id, `${f.short}: object instead of a value`);
					break;
				}
				if (!allowedValue(f, str(v))) add("warning", "value", f.id, `${f.short}: "${str(v)}" not in the schema`);
				break;
			}
			case "multi": {
				if (isObj(v)) {
					add("error", "type", f.id, `${f.short}: object instead of a list`);
					break;
				}
				const list = Array.isArray(v) ? v.map(str) : [str(v)];
				const bad = list.filter((x) => x && !allowedValue(f, x));
				if (bad.length) add("warning", "value", f.id, `${f.short}: ${bad.map((b) => `"${b}"`).join(", ")} not in the schema`);
				const nulls = list.filter((x) => f.nulls.includes(x) && !f.values.includes(x));
				if (nulls.length && nulls.length < list.length) add("warning", "value", f.id, `${f.short}: "${nulls[0]}" together with other values`);
				break;
			}
			case "number":
				if (typeof v !== "number" && !f.nulls.includes(str(v)) && !Number.isFinite(Number(str(v)))) add("error", "type", f.id, `${f.short}: not a number`);
				break;
			case "object": {
				if (!isObj(v)) {
					add("error", "type", f.id, `${f.short}: not an object`);
					break;
				}
				if (f.keys.length) {
					const extra = Object.keys(v).filter((k) => !f.keys.some((x) => x.key === k));
					if (extra.length) add("warning", "key", f.id, `${f.short}: unknown keys ${extra.join(", ")}`);
				}
				break;
			}
			default:
				if (typeof v === "object") add("warning", "type", f.id, `${f.short}: list or object instead of text`);
		}
		if (f.evidence && informative(f, v) && !str(r.evidence[f.id])) add("warning", "evidence", f.id, `${f.short}: evidence missing`);
	}
	return issues;
}

/** The YAML inside the first fenced block of a text, or the whole text if there is none. */
export function yamlOfAnswer(text: string): string {
	const m = /```(?:ya?ml)?[^\n]*\n([\s\S]*?)```/.exec(text);
	return (m ? m[1] : text).trim();
}

/** Read an extraction block pasted from an LLM answer. */
export function parsePastedExtraction(text: string, yaml: Yaml): { record: ExtractionRecord | null; errors: string[]; full: boolean } {
	const body = yamlOfAnswer(text);
	if (!body) return { record: null, errors: ["Empty input"], full: false };
	let raw: unknown;
	try {
		raw = yaml.parse(body);
	} catch (e) {
		return { record: null, errors: [`YAML: ${e instanceof Error ? e.message : String(e)}`], full: false };
	}
	const { record, errors } = parseExtractionBlock(raw);
	if (record) {
		// placeholders of the template ("" and null) count as not answered
		for (const [k, v] of Object.entries(record.values)) if (isEmpty(v) || (isObj(v) && Object.values(v).every(isEmpty))) delete record.values[k];
		for (const [k, v] of Object.entries(record.evidence)) if (!v) delete record.evidence[k];
	}
	// a full answer decides inclusion; a supplement leaves it alone
	return { record, errors, full: isObj(raw) && "included" in raw };
}

/**
 * Apply an answer to a record: the fields in `patch` replace those of
 * `base`, evidence likewise; the schema version is taken from the patch. A
 * `full` answer (with `included`) also sets inclusion and exclusion criterion.
 */
export function mergeRecord(base: ExtractionRecord, patch: ExtractionRecord, full = false): ExtractionRecord {
	const out: ExtractionRecord = JSON.parse(JSON.stringify(base)) as ExtractionRecord;
	if (full) {
		out.included = patch.included;
		out.exclusionCriterion = patch.exclusionCriterion;
	}
	for (const [k, v] of Object.entries(patch.values)) out.values[k] = v;
	for (const [k, v] of Object.entries(patch.evidence)) out.evidence[k] = v;
	if (patch.schemaVersion !== null) out.schemaVersion = patch.schemaVersion;
	if (patch.extracted) out.extracted = patch.extracted;
	return out;
}

/**
 * Fields to ask again for a paper: fields missing from its block plus fields
 * added or changed after the schema version the paper was coded with.
 */
export function supplementFields(r: ExtractionRecord | null, schema: ProjectSchema): string[] {
	const version = r?.schemaVersion ?? 0;
	return schema.fields.filter((f) => f.ask && (!r || isEmpty(r.values[f.id]) || f.since > version)).map((f) => f.id);
}

/** Issue counts over all records, by kind, plus the keys per kind. */
export function summarizeIssues(all: Map<string, Issue[]>): { kind: Issue["kind"]; level: IssueLevel; count: number; keys: string[] }[] {
	const by = new Map<string, { kind: Issue["kind"]; level: IssueLevel; count: number; keys: string[] }>();
	for (const [key, issues] of all) {
		for (const i of issues) {
			const id = i.kind + "|" + i.level;
			const e = by.get(id) ?? { kind: i.kind, level: i.level, count: 0, keys: [] };
			e.count++;
			if (!e.keys.includes(key)) e.keys.push(key);
			by.set(id, e);
		}
	}
	return [...by.values()].sort((a, b) => (a.level === b.level ? b.count - a.count : a.level === "error" ? -1 : 1));
}
