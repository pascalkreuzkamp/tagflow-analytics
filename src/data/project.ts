/**
 * Project note: a Markdown note in the vault that holds the project
 * definition (Zotero collection, schema, criteria, gaps, presets …) as
 * frontmatter plus fenced YAML blocks tagged ```yaml tagflow-<section>.
 * Prose around the blocks is the user's and survives every save. Pure module;
 * the YAML parser is injected.
 */
import type { TagflowConfig } from "../types";
import { parseConfigObject } from "./config";
import { applySchema } from "./fields";
import { ProjectSchema, parseSchema, schemaToObject } from "./schema";

export interface Yaml {
	parse(text: string): unknown;
	stringify(value: unknown): string;
}

export interface ScreeningCriteria {
	/** Inclusion criteria; "IC1: text" keeps its code. */
	include: string[];
	exclude: { id: string; text: string }[];
	/** Decision rules for borderline cases, id → text. */
	rules: { id: string; text: string }[];
}

export interface Project {
	name: string;
	/** Zotero library: "group:<id>" or "user". */
	library: string;
	/** Collection path inside the library, "/"-separated. */
	collection: string;
	/** Field id the direct subcollections become (default "topic"), or "" for none. */
	subcollectionsAs: string;
	/** Further collections shown as context (reviews, foundations …), label → collection path. */
	context?: { label: string; collection: string }[];
	/** Zotero collection for papers added by DOI or from snowballing. */
	inbox?: string;
	/** Zotero key of each collection path above (path → key), kept up to date by TagFlow. */
	collectionKeys?: Record<string, string>;
	/** Research question and scope, for the prompts. */
	description: string;
	schema: ProjectSchema;
	criteria: ScreeningCriteria;
	config: TagflowConfig;
}

export const SECTIONS = ["fields", "criteria", "groups", "gaps", "planned", "presets", "matrix", "weights"] as const;
export type Section = (typeof SECTIONS)[number];

const HEADINGS: Record<Section, string> = {
	fields: "Fields",
	criteria: "Inclusion and exclusion criteria",
	groups: "Groups",
	gaps: "Gaps",
	planned: "Planned paper",
	presets: "Filter presets",
	matrix: "Matrix presets",
	weights: "Similarity weights",
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

const FM_RE = /^---\n([\s\S]*?)\n---\n?/;
const BLOCK_RE = /^```ya?ml tagflow-([a-z]+)[^\n]*\n([\s\S]*?)^```[ \t]*$/gm;

/** Frontmatter and the tagflow YAML blocks of a note. */
export function readBlocks(md: string, yaml: Yaml): { frontmatter: Obj; blocks: Partial<Record<Section, unknown>>; errors: string[] } {
	const errors: string[] = [];
	let frontmatter: Obj = {};
	const fm = FM_RE.exec(md);
	if (fm) {
		try {
			const v = yaml.parse(fm[1]);
			if (isObj(v)) frontmatter = v;
		} catch (e) {
			errors.push(`frontmatter: ${e instanceof Error ? e.message : String(e)}`);
		}
	}
	const blocks: Partial<Record<Section, unknown>> = {};
	for (const m of md.matchAll(BLOCK_RE)) {
		const name = m[1] as Section;
		if (!SECTIONS.includes(name)) {
			errors.push(`unknown block tagflow-${m[1]}`);
			continue;
		}
		try {
			blocks[name] = yaml.parse(m[2]) ?? null;
		} catch (e) {
			errors.push(`block ${name}: ${e instanceof Error ? e.message : String(e)}`);
		}
	}
	return { frontmatter, blocks, errors };
}

/** The criteria block: include list, exclude and rules as maps (id → text) or lists. */
export function parseCriteria(raw: unknown): ScreeningCriteria {
	const cr = isObj(raw) ? raw : {};
	const entries = (v: unknown, prefix: string) =>
		isObj(v)
			? Object.entries(v).map(([id, text]) => ({ id, text: str(text) }))
			: Array.isArray(v)
			? v.map((t, i) => ({ id: `${prefix}${i + 1}`, text: str(t) }))
			: [];
	return {
		include: Array.isArray(cr.include)
			? cr.include.map(str).filter(Boolean)
			: entries(cr.include, "IC").map((e) => `${e.id}: ${e.text}`),
		exclude: entries(cr.exclude, "EC"),
		rules: entries(cr.rules, "R"),
	};
}

export function isProjectNote(frontmatter: Obj | undefined): boolean {
	return !!frontmatter && frontmatter["tagflow-project"] === true;
}

export function parseProjectNote(md: string, yaml: Yaml, fallbackName = ""): { project: Project; errors: string[] } {
	const { frontmatter: fm, blocks, errors } = readBlocks(md, yaml);
	const version = Number(fm["schema-version"]);
	const { schema, errors: se } = parseSchema(blocks.fields ?? {}, Number.isFinite(version) && version > 0 ? version : 1);
	errors.push(...se);
	// Config entries are validated against the fields of this project.
	applySchema(schema);
	const criteria = parseCriteria(blocks.criteria);
	const raw: Obj = {};
	if (blocks.groups !== undefined) raw.groups = blocks.groups ?? {};
	if (blocks.gaps !== undefined) raw.gaps = blocks.gaps ?? [];
	if (blocks.planned !== undefined) raw.planned_paper = blocks.planned;
	if (blocks.presets !== undefined) raw.presets = blocks.presets ?? {};
	if (blocks.matrix !== undefined) raw.matrix_presets = blocks.matrix ?? [];
	if (blocks.weights !== undefined) raw.similarity = { weights: blocks.weights ?? {} };
	return {
		project: {
			name: str(fm.name) || fallbackName,
			library: str(fm.library) || "user",
			collection: str(fm.collection),
			subcollectionsAs: fm["subcollections-as"] === undefined ? "topic" : str(fm["subcollections-as"]),
			context: parseContext(fm.context, errors),
			inbox: str(fm.inbox).replace(/^\/+|\/+$/g, "") || undefined,
			collectionKeys: parseKeys(fm["collection-keys"]),
			description: str(fm.description),
			schema,
			criteria,
			config: rawConfig(raw, errors),
		},
		errors,
	};
}

/** `collection-keys:` in the frontmatter, a map collection path → Zotero key. */
function parseKeys(v: unknown): Record<string, string> {
	if (!isObj(v)) return {};
	const out: Record<string, string> = {};
	for (const [path, key] of Object.entries(v)) {
		const k = str(key);
		if (/^[A-Z0-9]{8}$/.test(k)) out[path.replace(/^\/+|\/+$/g, "")] = k;
	}
	return out;
}

/** `context:` in the frontmatter, a map label → collection path or list of paths. */
function parseContext(v: unknown, errors: string[]): { label: string; collection: string }[] {
	if (v === undefined || v === null) return [];
	if (typeof v !== "object" || Array.isArray(v)) {
		errors.push("context must be a map label → collection path");
		return [];
	}
	return Object.entries(v as Obj)
		.flatMap(([label, c]) => (Array.isArray(c) ? c : [c]).map((x) => ({ label: label.trim(), collection: str(x).replace(/^\/+|\/+$/g, "") })))
		.filter((c) => c.label && c.collection);
}

/** Context entries back to the frontmatter map; a label with several collections gets a list. */
function renderContext(context: { label: string; collection: string }[]): Record<string, string | string[]> {
	const out: Record<string, string[]> = {};
	for (const c of context) (out[c.label] ??= []).push(c.collection);
	return Object.fromEntries(Object.entries(out).map(([l, cs]) => [l, cs.length === 1 ? cs[0] : cs]));
}

/** parseConfigObject needs the schema applied to the field registry first; callers do that. */
function rawConfig(raw: Obj, errors: string[]): TagflowConfig {
	const { config, errors: ce } = parseConfigObject(raw);
	errors.push(...ce);
	return config;
}

/** Plain objects of all blocks of a project. */
export function projectBlocks(p: Project): Record<Section, unknown> {
	return {
		fields: schemaToObject(p.schema),
		criteria: {
			include: p.criteria.include,
			exclude: Object.fromEntries(p.criteria.exclude.map((e) => [e.id, e.text])),
			...(p.criteria.rules.length ? { rules: Object.fromEntries(p.criteria.rules.map((r) => [r.id, r.text])) } : {}),
		},
		groups: p.config.groups,
		gaps: p.config.gaps,
		planned: p.config.planned_paper,
		presets: p.config.presets,
		matrix: p.config.matrix_presets,
		weights: p.config.similarity.weights,
	};
}

function frontmatterOf(p: Project): Obj {
	return {
		"tagflow-project": true,
		name: p.name,
		library: p.library,
		collection: p.collection,
		"subcollections-as": p.subcollectionsAs,
		...(p.context?.length ? { context: renderContext(p.context) } : {}),
		...(p.inbox ? { inbox: p.inbox } : {}),
		...(p.collectionKeys && Object.keys(p.collectionKeys).length ? { "collection-keys": p.collectionKeys } : {}),
		"schema-version": p.schema.version,
		...(p.description ? { description: p.description } : {}),
	};
}

/**
 * Render the project into a note. With `previous`, prose, other frontmatter
 * keys and the position of existing blocks are kept; only block contents and
 * the project keys change. Missing blocks are appended with a heading.
 */
export function renderProjectNote(p: Project, yaml: Yaml, previous?: string, only?: Section[]): string {
	const blocks = projectBlocks(p);
	const dump = (v: unknown) => {
		const s = yaml.stringify(v);
		return s.endsWith("\n") ? s : s + "\n";
	};
	let md = previous ?? `# ${p.name}\n\nProject definition for TagFlow Research. The schema editor maintains the YAML blocks; text outside the blocks is kept.\n`;
	let fm: Obj = {};
	const m = FM_RE.exec(md);
	if (m) {
		try {
			const v = yaml.parse(m[1]);
			if (isObj(v)) fm = v;
		} catch {
			fm = {};
		}
		md = md.slice(m[0].length);
	}
	fm = { ...fm, ...frontmatterOf(p) };
	const present = new Set<string>();
	md = md.replace(BLOCK_RE, (all, name: string) => {
		present.add(name);
		if (!SECTIONS.includes(name as Section) || (only && !only.includes(name as Section))) return all;
		return "```yaml tagflow-" + name + "\n" + dump(blocks[name as Section]) + "```";
	});
	for (const s of SECTIONS) {
		if (present.has(s) || (only && !only.includes(s))) continue;
		md = md.replace(/\n*$/, "\n") + `\n## ${HEADINGS[s]}\n\n` + "```yaml tagflow-" + s + "\n" + dump(blocks[s]) + "```\n";
	}
	return "---\n" + dump(fm) + "---\n" + md;
}
