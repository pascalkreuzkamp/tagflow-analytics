import type {
	FacetState,
	FilterPreset,
	GapDef,
	GroupDef,
	MatrixPreset,
	TagflowConfig,
} from "../types";
import { FIELD_BY_ID, resolveField } from "./fields";
import { validateQuery } from "./query";

export const CONFIG_VERSION = 1;

export function defaultConfig(): TagflowConfig {
	return {
		version: CONFIG_VERSION,
		groups: {},
		gaps: [],
		planned_paper: { label: "Planned paper", values: {} },
		presets: {},
		matrix_presets: [],
		similarity: { weights: {} },
	};
}

export function serializeConfig(c: TagflowConfig): string {
	return JSON.stringify(c, null, 2) + "\n";
}

function isObj(v: unknown): v is Record<string, unknown> {
	return !!v && typeof v === "object" && !Array.isArray(v);
}

function strList(v: unknown): string[] {
	return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function facetStates(v: unknown, where: string, errors: string[]): Record<string, FacetState> {
	const out: Record<string, FacetState> = {};
	if (v === undefined) return out;
	if (!isObj(v)) {
		errors.push(`${where}: facets must be an object`);
		return out;
	}
	for (const [f, states] of Object.entries(v)) {
		const id = resolveField(f);
		if (!id) {
			errors.push(`${where}: unknown field "${f}"`);
			continue;
		}
		if (!isObj(states)) continue;
		const st: FacetState = {};
		for (const [val, s] of Object.entries(states)) if (s === 1 || s === -1) st[val] = s;
		out[id] = st;
	}
	return out;
}

/**
 * Parse and validate a legacy tagflow-config.json. Missing sections fall back to the
 * empty defaults; invalid entries are dropped and reported, never silently changed
 * in the file.
 */
export function parseConfig(text: string): { config: TagflowConfig; errors: string[] } {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (e) {
		return { config: defaultConfig(), errors: [`invalid JSON: ${e instanceof Error ? e.message : String(e)}`] };
	}
	return parseConfigObject(raw);
}

/** Validate a config object (from JSON or the YAML blocks of a project note). */
export function parseConfigObject(raw: unknown): { config: TagflowConfig; errors: string[] } {
	const errors: string[] = [];
	const def = defaultConfig();
	if (!isObj(raw)) return { config: def, errors: ["config must be an object"] };

	const groups: Record<string, GroupDef> = isObj(raw.groups) ? (raw.groups as Record<string, GroupDef>) : def.groups;
	if (raw.groups !== undefined && !isObj(raw.groups)) errors.push("groups must be an object");
	const validGroups: Record<string, GroupDef> = {};
	for (const [id, g] of Object.entries(groups)) {
		const errs = validateQuery(g, groups);
		if (errs.length) errors.push(`group ${id}: ${errs.join("; ")}`);
		else validGroups[id] = g;
	}

	const gaps: GapDef[] = [];
	const gapList = Array.isArray(raw.gaps) ? raw.gaps : raw.gaps === undefined ? def.gaps : [];
	if (raw.gaps !== undefined && !Array.isArray(raw.gaps)) errors.push("gaps must be a list");
	for (const g of gapList) {
		if (!isObj(g) || typeof g.id !== "string") {
			errors.push("gap without id skipped");
			continue;
		}
		const gap = { ...(g as unknown as GapDef) };
		gap.title = typeof g.title === "string" ? g.title : gap.id;
		for (const k of ["query", "context_query"] as const) {
			const q = gap[k];
			if (q === null || q === undefined) continue;
			const errs = validateQuery(q, validGroups);
			if (errs.length) {
				errors.push(`gap ${gap.id} ${k}: ${errs.join("; ")}`);
				gap[k] = null;
			}
		}
		if (gap.query === undefined) gap.query = null;
		gap.papers = strList(g.papers);
		const t = isObj(g.thresholds) ? g.thresholds : {};
		gap.thresholds = {
			open: Number.isFinite(Number(t.open)) ? Number(t.open) : 0,
			thin: Number.isFinite(Number(t.thin)) ? Number(t.thin) : 2,
		};
		if (gap.matrix && isObj(gap.matrix)) {
			gap.matrix = {
				preset: String(gap.matrix.preset ?? ""),
				filter: facetStates(gap.matrix.filter, `gap ${gap.id} matrix`, errors),
			};
		}
		gaps.push(gap);
	}

	const presetsRaw = isObj(raw.presets) ? raw.presets : raw.presets === undefined ? def.presets : {};
	const presets: Record<string, FilterPreset> = {};
	for (const [id, p] of Object.entries(presetsRaw)) {
		if (!isObj(p)) continue;
		const f = isObj(p.filter) ? p.filter : {};
		presets[id] = {
			label: typeof p.label === "string" ? p.label : id,
			filter: {
				facets: facetStates(f.facets, `preset ${id}`, errors),
				modes: isObj(f.modes) ? (f.modes as Record<string, "any" | "all">) : {},
				search: typeof f.search === "string" ? f.search : "",
			},
		};
		if (isObj(p.scope)) {
			presets[id].scope = { label: String(p.scope.label ?? id), keys: strList(p.scope.keys) };
		}
		if (typeof p.tab === "string" && p.tab) presets[id].tab = p.tab;
		if (isObj(p.view)) presets[id].view = p.view;
	}

	const mpRaw = Array.isArray(raw.matrix_presets) ? raw.matrix_presets : raw.matrix_presets === undefined ? def.matrix_presets : [];
	const matrixPresets: MatrixPreset[] = [];
	for (const m of mpRaw) {
		if (!isObj(m) || typeof m.id !== "string" || !isObj(m.rows) || !isObj(m.cols)) {
			errors.push("matrix preset without id, rows or cols skipped");
			continue;
		}
		const r = resolveField(String(m.rows.field));
		const c = resolveField(String(m.cols.field));
		if (!r || !c || !FIELD_BY_ID.get(r)?.matrix || !FIELD_BY_ID.get(c)?.matrix) {
			errors.push(`matrix preset ${m.id}: unknown or unsupported field`);
			continue;
		}
		matrixPresets.push({
			id: m.id,
			label: typeof m.label === "string" ? m.label : m.id,
			rows: { field: r, values: Array.isArray(m.rows.values) ? strList(m.rows.values) : undefined },
			cols: { field: c, values: Array.isArray(m.cols.values) ? strList(m.cols.values) : undefined },
			filter: m.filter ? facetStates(m.filter, `matrix preset ${m.id}`, errors) : undefined,
		});
	}

	let planned = def.planned_paper;
	if (isObj(raw.planned_paper)) {
		const pp = raw.planned_paper;
		const values: Record<string, string[]> = {};
		if (isObj(pp.values)) {
			for (const [f, v] of Object.entries(pp.values)) {
				if (!resolveField(f)) errors.push(`planned_paper: unknown field "${f}"`);
				else values[f] = strList(v);
			}
		}
		planned = {
			label: typeof pp.label === "string" ? pp.label : def.planned_paper.label,
			topic: typeof pp.topic === "string" ? pp.topic : undefined,
			values,
		};
	}

	const weights: Record<string, number> = {};
	const wRaw = isObj(raw.similarity) && isObj(raw.similarity.weights) ? raw.similarity.weights : def.similarity.weights;
	for (const [f, w] of Object.entries(wRaw)) {
		const n = Number(w);
		if (!resolveField(f)) errors.push(`similarity: unknown field "${f}"`);
		else if (Number.isFinite(n) && n > 0) weights[f] = n;
	}

	return {
		config: {
			version: typeof raw.version === "number" ? raw.version : CONFIG_VERSION,
			groups: validGroups,
			gaps,
			planned_paper: planned,
			presets,
			matrix_presets: matrixPresets,
			similarity: { weights },
		},
		errors,
	};
}

/** Group label or id. */
export function groupLabel(config: TagflowConfig, id: string): string {
	return config.groups[id]?.label ?? id;
}

