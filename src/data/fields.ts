/**
 * Registry of the dimensions of the active project: a few built-in fields
 * (topic, reading status, groups, year, inclusion, tags) plus the fields of
 * the project schema. `applySchema` swaps the schema part; everything else
 * reads the registry through the functions below.
 */
import { DEFAULT_NULLS, FacetLevel, ProjectSchema, SchemaField, codeOf } from "./schema";

export interface FieldDef {
	id: string;
	/** Short code shown in the UI and accepted in queries, e.g. "D8a". */
	short: string;
	label: string;
	/** Facet in the filter panel: true, "more" (collapsed under "More fields") or false. */
	facet: FacetLevel;
	/** Selectable as matrix row/column and graph dimension. */
	matrix: boolean;
	/** Schema definition; undefined for built-in fields. */
	schema?: SchemaField;
}

const BUILTIN_HEAD: FieldDef[] = [
	{ id: "topic", short: "Topic", label: "Topic", facet: true, matrix: true },
	{ id: "reading", short: "Reading", label: "Reading status", facet: true, matrix: true },
	{ id: "favorite", short: "Favorites", label: "Favorites", facet: true, matrix: false },
];
const BUILTIN_TAIL: FieldDef[] = [
	{ id: "group", short: "Groups", label: "Groups", facet: "more", matrix: true },
	{ id: "year", short: "Year", label: "Year", facet: "more", matrix: true },
	{ id: "inclusion", short: "Inclusion", label: "Inclusion", facet: true, matrix: false },
	{ id: "tags", short: "Tags", label: "Zotero tags", facet: true, matrix: true },
	{ id: "venue_type", short: "Venue type", label: "Venue type", facet: true, matrix: true },
	{ id: "ai", short: "AI", label: "AI style", facet: true, matrix: true },
];
const BUILTIN_ALIASES: Record<string, string> = {
	thema: "topic",
	cluster: "topic",
	gruppen: "group",
	groups: "group",
	read_status: "reading",
	lesestatus: "reading",
	reading_status: "reading",
	favoriten: "favorite",
	jahr: "year",
	"venue type": "venue_type",
	venuetype: "venue_type",
	"venue-type": "venue_type",
	publikationstyp: "venue_type",
	ki: "ai",
	ai_style: "ai",
	ai_screening: "ai",
};

/** All fields of the active project in display order (mutated in place by applySchema). */
export const FIELDS: FieldDef[] = [...BUILTIN_HEAD, ...BUILTIN_TAIL];
export const FIELD_BY_ID = new Map<string, FieldDef>(FIELDS.map((f) => [f.id, f]));
let aliases: Record<string, string> = { ...BUILTIN_ALIASES };
let active: ProjectSchema = { version: 1, fields: [] };

/** Values that never count as a match (similarity, "exists", neighbour coverage). */
export const NULL_VALUES = new Set<string>(["", "n/a", ...DEFAULT_NULLS]);

export function applySchema(schema: ProjectSchema): void {
	active = schema;
	const defs: FieldDef[] = schema.fields
		.filter((f) => !FIELD_BY_ID_BUILTIN.has(f.id))
		.map((f) => ({ id: f.id, short: f.short, label: f.label, facet: f.facet, matrix: f.matrix, schema: f }));
	FIELDS.length = 0;
	FIELDS.push(...BUILTIN_HEAD, ...defs, ...BUILTIN_TAIL);
	FIELD_BY_ID.clear();
	for (const f of FIELDS) FIELD_BY_ID.set(f.id, f);
	aliases = { ...BUILTIN_ALIASES };
	for (const f of defs) if (f.short !== f.id) aliases[f.short] = f.id;
	NULL_VALUES.clear();
	for (const v of ["", "n/a", ...DEFAULT_NULLS, ...schema.fields.flatMap((f) => f.nulls)]) NULL_VALUES.add(v.toLowerCase());
}

const FIELD_BY_ID_BUILTIN = new Set([...BUILTIN_HEAD, ...BUILTIN_TAIL].map((f) => f.id));

export function activeSchema(): ProjectSchema {
	return active;
}

export function schemaField(id: string): SchemaField | undefined {
	return FIELD_BY_ID.get(id)?.schema;
}

export function isBuiltin(id: string): boolean {
	return FIELD_BY_ID_BUILTIN.has(id);
}

/** Resolve a field name or alias (case-insensitive for aliases) to its canonical id, or null. */
export function resolveField(name: string): string | null {
	if (FIELD_BY_ID.has(name)) return name;
	if (aliases[name]) return aliases[name];
	const lower = name.toLowerCase();
	for (const f of FIELDS) if (f.id.toLowerCase() === lower) return f.id;
	for (const [alias, id] of Object.entries(aliases)) {
		if (alias.toLowerCase() === lower) return id;
	}
	return null;
}

export function fieldLabel(id: string): string {
	const f = FIELD_BY_ID.get(id);
	if (!f) return id;
	return f.short === f.label ? f.label : `${f.short} ${f.label}`;
}

/** Categorical schema fields (single, multi, object), in schema order. */
export function categoricalFields(opts: { matrix?: boolean } = {}): string[] {
	return FIELDS.filter((f) => f.schema && f.schema.type !== "text" && f.schema.type !== "number" && (!opts.matrix || f.matrix)).map((f) => f.id);
}

export function isInformative(v: string): boolean {
	return !NULL_VALUES.has(v.trim().toLowerCase());
}

/** Facet value of a code-prefixed value, e.g. "A" for "A encoder (…)". */
export function valueCode(fieldId: string, value: string): string | null {
	const f = schemaField(fieldId);
	return f && f.codes.length ? codeOf(f, value) : null;
}

/** Display label of a facet value from the schema (codes, object keys), or null. */
export function schemaValueLabel(fieldId: string, value: string): string | null {
	const f = schemaField(fieldId);
	if (!f) return null;
	const c = f.codes.find((x) => x.code === value);
	if (c) return c.label;
	const k = f.keys.find((x) => x.key === value);
	return k ? k.label : null;
}

export const OTHER = "other";

export function isOtherValue(v: string): boolean {
	return /^other\s*:/i.test(v.trim()) || v.trim().toLowerCase() === OTHER;
}

export const DERIVED_LABELS: Record<string, Record<string, string>> = {
	inclusion: { included: "included", excluded: "excluded" },
	favorite: { favorite: "★ favorite" },
	ai: { none: "not screened" },
};

/**
 * Short codes of the fields used to describe a paper profile (planned paper,
 * neighbour comparison): categorical matrix fields without object fields and
 * without fields that have a role (status, source).
 */
export function profileFields(): string[] {
	return FIELDS.filter((f) => f.schema && f.matrix && (f.schema.type === "single" || f.schema.type === "multi") && !f.schema.role).map((f) => f.short);
}

/** Field ids for cluster profiles: topic plus the profile fields. */
export function clusterFields(): string[] {
	return ["topic", ...profileFields().map((s) => resolveField(s) as string)];
}
