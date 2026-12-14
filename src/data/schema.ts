/**
 * Project schema: the dimensions a project extracts from its papers. Lives as
 * a YAML block in the project note and drives facets, matrix, similarity,
 * prompts and validation. Pure module.
 */

export type FieldType = "single" | "multi" | "text" | "number" | "object";

/** Special meaning of a field for the UI (one field per role). */
export type FieldRole = "title" | "venue" | "key_finding" | "status" | "comment" | "source";

/** true = facet in the filter, "more" = under "Weitere Felder" (collapsed), false = no facet. */
export type FacetLevel = boolean | "more";

export interface SchemaField {
	/** Key in the extraction block, e.g. "D4_efficiency_method". */
	id: string;
	/** Short code shown in the UI and accepted in queries, e.g. "D4". */
	short: string;
	label: string;
	type: FieldType;
	/** Allowed values in display order (single/multi). Empty = open list. */
	values: string[];
	/** Description per value, used in prompts and tooltips. */
	descriptions: Record<string, string>;
	/** Values that mean "no information" for this field. */
	nulls: string[];
	/**
	 * Prefix codes: a value "A encoder (…)" counts as facet value "A".
	 * Order = display order; label per code.
	 */
	codes: { code: string; label: string }[];
	/** Keys of an object field with labels; the facet shows which keys are reported. */
	keys: { key: string; label: string }[];
	/** Old value → current value, applied when reading notes. */
	aliases: Record<string, string>;
	facet: FacetLevel;
	matrix: boolean;
	/** Question for the extraction prompt. */
	prompt: string;
	role: FieldRole | null;
	/** Ask for an evidence quote in the prompt. */
	evidence: boolean;
	/** Part of the extraction prompt; false for fields the user fills (e.g. the search source). */
	ask: boolean;
	/** Schema version in which the field was added or its values last changed. */
	since: number;
}

export interface ProjectSchema {
	version: number;
	fields: SchemaField[];
}

export const DEFAULT_NULLS = ["none", "not reported", "not applicable"];

const TYPES: FieldType[] = ["single", "multi", "text", "number", "object"];
const ROLES: FieldRole[] = ["title", "venue", "key_finding", "status", "comment", "source"];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** List or map (value → description) to ordered values plus descriptions. */
function valueList(v: unknown): { values: string[]; descriptions: Record<string, string> } {
	const values: string[] = [];
	const descriptions: Record<string, string> = {};
	if (Array.isArray(v)) {
		for (const x of v) {
			if (isObj(x)) {
				for (const [k, d] of Object.entries(x)) {
					values.push(k);
					if (str(d)) descriptions[k] = str(d);
				}
			} else if (str(x)) values.push(str(x));
		}
	} else if (isObj(v)) {
		for (const [k, d] of Object.entries(v)) {
			values.push(k);
			if (str(d)) descriptions[k] = str(d);
		}
	}
	return { values: [...new Set(values)], descriptions };
}

function labelled(v: unknown, keyName: string): { [k: string]: string; label: string }[] {
	const out: { [k: string]: string; label: string }[] = [];
	if (Array.isArray(v)) for (const x of v) out.push({ [keyName]: str(x), label: str(x) });
	else if (isObj(v)) for (const [k, l] of Object.entries(v)) out.push({ [keyName]: k, label: str(l) || k });
	return out.filter((x) => x[keyName]);
}

/** Field with defaults for everything not given. */
export function makeField(id: string, partial: Partial<SchemaField> = {}): SchemaField {
	const type = partial.type ?? "multi";
	const categorical = type === "single" || type === "multi" || type === "object";
	return {
		id,
		short: partial.short || id,
		label: partial.label || partial.short || id,
		type,
		values: partial.values ?? [],
		descriptions: partial.descriptions ?? {},
		nulls: partial.nulls ?? (categorical ? [...DEFAULT_NULLS] : []),
		codes: partial.codes ?? [],
		keys: partial.keys ?? [],
		aliases: partial.aliases ?? {},
		facet: partial.facet ?? categorical,
		matrix: partial.matrix ?? categorical,
		prompt: partial.prompt ?? "",
		role: partial.role ?? null,
		evidence: partial.evidence ?? type !== "text",
		ask: partial.ask ?? true,
		since: partial.since ?? 1,
	};
}

/** Parse the `fields` YAML block (already parsed to an object). Invalid entries are reported and skipped. */
export function parseSchema(raw: unknown, version = 1): { schema: ProjectSchema; errors: string[] } {
	const errors: string[] = [];
	const fields: SchemaField[] = [];
	const seen = new Set<string>();
	const entries: [string, unknown][] = Array.isArray(raw)
		? raw.map((x) => [isObj(x) ? str(x.id) : "", x] as [string, unknown])
		: isObj(raw)
		? Object.entries(raw)
		: [];
	if (raw !== undefined && raw !== null && !entries.length && !(Array.isArray(raw) || isObj(raw))) errors.push("fields: must be a map");
	for (const [id, def] of entries) {
		if (!id) {
			errors.push("field without id skipped");
			continue;
		}
		if (seen.has(id)) {
			errors.push(`field ${id}: duplicate`);
			continue;
		}
		const d = isObj(def) ? def : {};
		const type = str(d.type) as FieldType;
		if (d.type !== undefined && !TYPES.includes(type)) errors.push(`field ${id}: unknown type "${str(d.type)}", using multi`);
		const role = str(d.role) as FieldRole;
		if (d.role !== undefined && !ROLES.includes(role)) errors.push(`field ${id}: unknown role "${str(d.role)}"`);
		const { values, descriptions } = valueList(d.values);
		const aliases: Record<string, string> = {};
		if (isObj(d.aliases)) for (const [a, b] of Object.entries(d.aliases)) if (str(b)) aliases[a] = str(b);
		const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
		fields.push(
			makeField(id, {
				short: str(d.short) || undefined,
				label: str(d.label) || undefined,
				type: TYPES.includes(type) ? type : undefined,
				values,
				descriptions,
				nulls: Array.isArray(d.null) ? d.null.map(str).filter(Boolean) : undefined,
				codes: labelled(d.codes, "code").map((c) => ({ code: c.code, label: c.label })),
				keys: labelled(d.keys, "key").map((k) => ({ key: k.key, label: k.label })),
				aliases,
				facet: d.facet === "more" ? "more" : bool(d.facet),
				matrix: bool(d.matrix),
				prompt: str(d.prompt),
				role: ROLES.includes(role) ? role : null,
				evidence: bool(d.evidence),
				ask: bool(d.ask),
				since: Number.isInteger(d.since) && (d.since as number) > 0 ? (d.since as number) : undefined,
			})
		);
		seen.add(id);
	}
	const shorts = new Map<string, string>();
	for (const f of fields) {
		const other = shorts.get(f.short.toLowerCase());
		if (other) errors.push(`field ${f.id}: short "${f.short}" also used by ${other}`);
		else shorts.set(f.short.toLowerCase(), f.id);
	}
	return { schema: { version, fields }, errors };
}

/** Plain object for the YAML block; defaults are left out to keep the note short. */
export function schemaToObject(schema: ProjectSchema): Record<string, Obj> {
	const out: Record<string, Obj> = {};
	for (const f of schema.fields) {
		const def = makeField(f.id, { type: f.type });
		const o: Obj = {};
		if (f.short !== f.id) o.short = f.short;
		o.label = f.label;
		o.type = f.type;
		if (f.role) o.role = f.role;
		if (f.values.length) {
			o.values = Object.keys(f.descriptions).length
				? Object.fromEntries(f.values.map((v) => [v, f.descriptions[v] ?? ""]))
				: [...f.values];
		}
		if (f.codes.length) o.codes = Object.fromEntries(f.codes.map((c) => [c.code, c.label]));
		if (f.keys.length) o.keys = Object.fromEntries(f.keys.map((k) => [k.key, k.label]));
		if (JSON.stringify(f.nulls) !== JSON.stringify(def.nulls)) o.null = [...f.nulls];
		if (Object.keys(f.aliases).length) o.aliases = { ...f.aliases };
		if (f.facet !== def.facet) o.facet = f.facet;
		if (f.matrix !== def.matrix) o.matrix = f.matrix;
		if (f.evidence !== def.evidence) o.evidence = f.evidence;
		if (f.ask !== def.ask) o.ask = f.ask;
		if (f.since !== def.since) o.since = f.since;
		if (f.prompt) o.prompt = f.prompt;
		out[f.id] = o;
	}
	return out;
}

/** Facet value of a raw value: prefix code if the field has codes. */
export function codeOf(field: SchemaField, value: string): string | null {
	const v = value.trim();
	let best: string | null = null;
	for (const { code } of field.codes) {
		if ((v === code || v.startsWith(code + " ")) && (!best || code.length > best.length)) best = code;
	}
	return best;
}

export function fieldRole(schema: ProjectSchema, role: FieldRole): SchemaField | undefined {
	return schema.fields.find((f) => f.role === role);
}
