/**
 * Description of a ```tagflow code block: which view, which papers. Parsed
 * from the block's YAML; unknown keys and invalid values become messages,
 * not exceptions.
 */
import type { MatrixMode, MatrixSort } from "../analysis/matrix";
import { resolveField } from "../data/fields";
import type { FacetState, Query } from "../types";

export const BLOCK_VIEWS = ["matrix", "gaps", "papers", "timeline", "neighbors"] as const;
export type BlockView = (typeof BLOCK_VIEWS)[number];

export interface BlockSpec {
	view: BlockView;
	/** Project the block belongs to; empty = the active project. */
	project: string;
	/** "included" (default) or "all" loaded papers (with excluded and context papers when they are shown). */
	base: "included" | "all";
	/** Facet filter: field id → value → 1 (must) / -1 (must not). Values are resolved against the data later. */
	filter: Record<string, FacetState>;
	where: Query | null;
	search: string;
	/** Gap ids: the gaps shown (gaps view) or whose hits are listed (papers view). */
	gaps: string[];
	/** Matrix */
	preset: string;
	rows: string;
	cols: string;
	mode: MatrixMode;
	sort: MatrixSort;
	hideEmpty: boolean;
	/** Papers */
	columns: string[];
	order: "year" | "title" | "author" | "key" | "ai";
	limit: number;
	/** Gaps: list the hits under the table. */
	list: boolean;
	/** Timeline */
	by: string;
	grain: "year" | "month";
	from: number | null;
	maxSeries: number;
	/** Neighbors: "planned" or the Zotero key of a corpus paper, and how many papers. */
	reference: string;
	k: number;
	caption: string;
}

export const DEFAULT_K = 15;

const KEYS = new Set([
	"view",
	"project",
	"base",
	"filter",
	"where",
	"group",
	"search",
	"gap",
	"gaps",
	"preset",
	"rows",
	"cols",
	"mode",
	"sort",
	"hide-empty",
	"columns",
	"limit",
	"list",
	"by",
	"grain",
	"from",
	"max-series",
	"reference",
	"k",
	"caption",
]);

export const PAPER_COLUMNS = ["title", "year", "topic", "authors", "venue", "key", "reading", "ai"];
const DEFAULT_COLUMNS = ["year", "topic", "title"];

function strings(v: unknown): string[] {
	if (v === undefined || v === null || v === "") return [];
	return (Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean);
}

function isObj(v: unknown): v is Record<string, unknown> {
	return !!v && typeof v === "object" && !Array.isArray(v);
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T, key: string, errors: string[]): T {
	if (v === undefined || v === null || v === "") return fallback;
	const s = String(v).trim().toLowerCase() as T;
	if (allowed.includes(s)) return s;
	errors.push(`${key}: "${String(v)}" is not one of ${allowed.join(", ")}`);
	return fallback;
}

function field(v: unknown, key: string, errors: string[]): string {
	if (v === undefined || v === null || v === "") return "";
	const id = resolveField(String(v).trim());
	if (!id) errors.push(`${key}: unknown field "${String(v)}"`);
	return id ?? "";
}

/**
 * Facet filter. Per field a value or a list; "!value" excludes. The object
 * form {value: 1 | -1} (as in matrix presets) is accepted too.
 */
export function parseFilter(v: unknown, errors: string[]): Record<string, FacetState> {
	const out: Record<string, FacetState> = {};
	if (v === undefined || v === null) return out;
	if (!isObj(v)) {
		errors.push("filter: expected a map of field → values");
		return out;
	}
	for (const [name, val] of Object.entries(v)) {
		const id = resolveField(name);
		if (!id) {
			errors.push(`filter: unknown field "${name}"`);
			continue;
		}
		const st: FacetState = { ...(out[id] ?? {}) };
		if (isObj(val)) {
			for (const [value, s] of Object.entries(val)) st[value] = Number(s) < 0 ? -1 : 1;
		} else {
			for (const s of strings(val)) {
				if (s.startsWith("!")) st[s.slice(1).trim()] = -1;
				else st[s] = 1;
			}
		}
		out[id] = st;
	}
	return out;
}

export function parseBlockSpec(raw: unknown): { spec: BlockSpec; errors: string[] } {
	const errors: string[] = [];
	const o: Record<string, unknown> = isObj(raw) ? raw : {};
	if (raw !== null && raw !== undefined && !isObj(raw)) errors.push("The block must contain YAML keys, e.g. view: matrix");
	for (const k of Object.keys(o)) if (!KEYS.has(k)) errors.push(`unknown key "${k}"`);

	let where: Query | null = null;
	if (o.where !== undefined && o.where !== null) {
		if (isObj(o.where)) where = o.where as unknown as Query;
		else errors.push("where: expected a condition, e.g. {field: D8a, in: [PTQ]}");
	}
	const groups = strings(o.group);
	if (groups.length) {
		const g: Query[] = groups.map((id) => ({ group: id }));
		where = where ? { all: [where, ...g] } : g.length === 1 ? g[0] : { all: g };
	}

	const columns: string[] = [];
	for (const c of strings(o.columns)) {
		const lower = c.toLowerCase();
		if (PAPER_COLUMNS.includes(lower)) columns.push(lower);
		else {
			const id = resolveField(c);
			if (id) columns.push(id);
			else errors.push(`columns: unknown column "${c}"`);
		}
	}

	const num = (v: unknown, key: string, fallback: number | null): number | null => {
		if (v === undefined || v === null || v === "") return fallback;
		const n = Number(v);
		if (Number.isFinite(n) && n >= 0) return Math.floor(n);
		errors.push(`${key}: expected a number`);
		return fallback;
	};

	const spec: BlockSpec = {
		view: oneOf(o.view, BLOCK_VIEWS, "papers", "view", errors),
		project: o.project === undefined || o.project === null ? "" : String(o.project).trim(),
		base: oneOf(o.base, ["included", "all"] as const, "included", "base", errors),
		filter: parseFilter(o.filter, errors),
		where,
		search: o.search === undefined || o.search === null ? "" : String(o.search),
		gaps: [...strings(o.gap), ...strings(o.gaps)],
		preset: o.preset === undefined || o.preset === null ? "" : String(o.preset).trim(),
		rows: field(o.rows, "rows", errors),
		cols: field(o.cols, "cols", errors),
		mode: oneOf(o.mode, ["abs", "row", "col"] as const, "abs", "mode", errors),
		sort: "schema",
		hideEmpty: o["hide-empty"] === true,
		columns: columns.length ? columns : DEFAULT_COLUMNS,
		order: "year",
		limit: num(o.limit, "limit", 0) ?? 0,
		list: o.list === true,
		by: field(o.by, "by", errors) || "topic",
		grain: oneOf(o.grain, ["year", "month"] as const, "year", "grain", errors),
		from: num(o.from, "from", null),
		maxSeries: num(o["max-series"], "max-series", 12) ?? 12,
		reference: o.reference === undefined || o.reference === null || o.reference === "" ? "planned" : String(o.reference).trim(),
		k: Math.max(1, num(o.k, "k", DEFAULT_K) ?? DEFAULT_K),
		caption: o.caption === undefined || o.caption === null ? "" : String(o.caption),
	};
	// "sort" means the matrix order in a matrix and the list order elsewhere.
	if (spec.view === "matrix") spec.sort = oneOf(o.sort, ["schema", "total"] as const, "schema", "sort", errors);
	else spec.order = oneOf(o.sort, ["year", "title", "author", "key", "ai"] as const, "year", "sort", errors);
	if (spec.view === "matrix" && !spec.preset && (!spec.rows || !spec.cols)) {
		errors.push("matrix: give a preset, or rows and cols");
	}
	return { spec, errors };
}

/** YAML-ready object of a block (for "Copy code block"); defaults are left out. */
export function blockObject(spec: Partial<BlockSpec> & { view: BlockView }): Record<string, unknown> {
	const o: Record<string, unknown> = { view: spec.view };
	if (spec.project) o.project = spec.project;
	if (spec.preset) o.preset = spec.preset;
	if (spec.view === "matrix" && !spec.preset) {
		o.rows = spec.rows;
		o.cols = spec.cols;
	}
	if (spec.mode && spec.mode !== "abs") o.mode = spec.mode;
	if (spec.view === "matrix" && spec.sort && spec.sort !== "schema") o.sort = spec.sort;
	if (spec.hideEmpty) o["hide-empty"] = true;
	if (spec.view === "timeline") {
		if (spec.by && spec.by !== "topic") o.by = spec.by;
		if (spec.grain && spec.grain !== "year") o.grain = spec.grain;
		if (spec.from) o.from = spec.from;
	}
	if (spec.view === "neighbors") {
		if (spec.reference && spec.reference !== "planned") o.reference = spec.reference;
		o.k = spec.k ?? DEFAULT_K;
	}
	if (spec.base === "all") o.base = "all";
	const filter: Record<string, string[]> = {};
	for (const [f, st] of Object.entries(spec.filter ?? {})) {
		const vals = Object.entries(st).map(([v, s]) => (s === -1 ? `!${v}` : v));
		if (vals.length) filter[f] = vals;
	}
	if (Object.keys(filter).length) o.filter = filter;
	if (spec.search?.trim()) o.search = spec.search.trim();
	if (spec.gaps?.length) o.gap = spec.gaps.length === 1 ? spec.gaps[0] : spec.gaps;
	return o;
}
