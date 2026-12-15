/**
 * Edits of the project schema made in the schema editor: add, change, move
 * and remove fields, rename values (old value becomes an alias), and the
 * schema version. Pure module; every function returns a new schema.
 */
import { RESERVED_KEYS } from "./extraction";
import { ProjectSchema, SchemaField, makeField } from "./schema";

const ID_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const BUILTIN_IDS = ["topic", "reading", "group", "year", "inclusion", "tags", "venue_type", "ai"];

/** Error message for a new field id, or null if it can be used. */
export function fieldIdError(id: string, schema: ProjectSchema): string | null {
	if (!ID_RE.test(id)) return "Use letters, digits and _, starting with a letter.";
	if (RESERVED_KEYS.includes(id) || BUILTIN_IDS.includes(id)) return `"${id}" is reserved.`;
	if (schema.fields.some((f) => f.id === id)) return `A field "${id}" already exists.`;
	return null;
}

/** One row of the value list in the editor: `from` is the value before editing ("" for new rows). */
export interface ValueRow {
	from: string;
	value: string;
	description: string;
}

/**
 * Values, descriptions and aliases from the edited rows. A row whose value
 * changed adds the alias old → new (and keeps aliases pointing to the old value working).
 */
export function applyValueRows(f: SchemaField, rows: ValueRow[]): Pick<SchemaField, "values" | "descriptions" | "aliases"> {
	const values: string[] = [];
	const descriptions: Record<string, string> = {};
	const aliases: Record<string, string> = { ...f.aliases };
	for (const r of rows) {
		const v = r.value.trim();
		if (!v || values.includes(v)) continue;
		values.push(v);
		if (r.description.trim()) descriptions[v] = r.description.trim();
		if (r.from && r.from !== v) {
			aliases[r.from] = v;
			for (const [a, b] of Object.entries(aliases)) if (b === r.from) aliases[a] = v;
		}
	}
	for (const v of values) delete aliases[v];
	return { values, descriptions, aliases };
}

/** True if papers coded before need a look again: type, values or object keys changed. */
export function isStructuralChange(a: SchemaField, b: SchemaField): boolean {
	return (
		a.type !== b.type ||
		JSON.stringify(a.values) !== JSON.stringify(b.values) ||
		JSON.stringify(a.keys.map((k) => k.key)) !== JSON.stringify(b.keys.map((k) => k.key)) ||
		JSON.stringify(a.codes.map((c) => c.code)) !== JSON.stringify(b.codes.map((c) => c.code))
	);
}

/**
 * Replace (or add, if `oldId` is null) a field. With `bump`, the schema
 * version goes up by one and the field records it in `since`.
 */
export function putField(schema: ProjectSchema, oldId: string | null, field: SchemaField, bump: boolean): ProjectSchema {
	const version = bump ? schema.version + 1 : schema.version;
	const f: SchemaField = { ...field, since: bump ? version : field.since };
	const fields = [...schema.fields];
	const i = oldId === null ? -1 : fields.findIndex((x) => x.id === oldId);
	if (i >= 0) fields[i] = f;
	else fields.push(f);
	return { version, fields };
}

export function newField(schema: ProjectSchema, id: string, type: SchemaField["type"]): SchemaField {
	return makeField(id, { type, since: schema.version + 1 });
}

export function moveField(schema: ProjectSchema, id: string, delta: -1 | 1): ProjectSchema {
	const fields = [...schema.fields];
	const i = fields.findIndex((f) => f.id === id);
	const j = i + delta;
	if (i < 0 || j < 0 || j >= fields.length) return schema;
	[fields[i], fields[j]] = [fields[j], fields[i]];
	return { ...schema, fields };
}

export function removeField(schema: ProjectSchema, id: string): ProjectSchema {
	return { ...schema, fields: schema.fields.filter((f) => f.id !== id) };
}

/**
 * Merge a schema drafted elsewhere (e.g. the schema prompt) into the current
 * one: new fields are appended, fields with the same id take the new
 * definition, no field is removed. Returns the result and what changed.
 */
export function mergeSchema(current: ProjectSchema, draft: ProjectSchema): { schema: ProjectSchema; added: string[]; changed: string[] } {
	const version = current.version + 1;
	const fields = [...current.fields];
	const added: string[] = [];
	const changed: string[] = [];
	for (const d of draft.fields) {
		const i = fields.findIndex((f) => f.id === d.id);
		if (i < 0) {
			fields.push({ ...d, since: version });
			added.push(d.id);
		} else if (JSON.stringify({ ...fields[i], since: 0 }) !== JSON.stringify({ ...d, since: 0 })) {
			fields[i] = { ...d, aliases: { ...fields[i].aliases, ...d.aliases }, since: isStructuralChange(fields[i], d) ? version : fields[i].since };
			changed.push(d.id);
		}
	}
	return { schema: { version: added.length || changed.length ? version : current.version, fields }, added, changed };
}
