import type { FacetState, FilterState, Paper, Scope } from "../types";

/* ---------- pure filter functions ---------- */

/** Groups combine with AND by default (e.g. weight compression AND edge hardware), all other facets with OR. */
export function defaultMode(field: string): "any" | "all" {
	return field === "group" ? "all" : "any";
}

export function modeOf(f: FilterState, field: string): "any" | "all" {
	return f.modes[field] ?? defaultMode(field);
}

export function emptyFilter(): FilterState {
	return { facets: {}, modes: {}, search: "" };
}

export function cloneFilter(f: FilterState): FilterState {
	const facets: Record<string, FacetState> = {};
	for (const [k, v] of Object.entries(f.facets)) facets[k] = { ...v };
	return { facets, modes: { ...f.modes }, search: f.search };
}

export function isFilterEmpty(f: FilterState): boolean {
	return f.search.trim() === "" && Object.values(f.facets).every((s) => Object.keys(s).length === 0);
}

/** One facet: excluded values never match; included values combine with OR ("any") or AND ("all"). */
export function matchesFacet(p: Paper, field: string, state: FacetState, mode: "any" | "all" = "any"): boolean {
	const vals = p.values[field] ?? [];
	const inc: string[] = [];
	for (const [v, s] of Object.entries(state)) {
		if (s === -1 && vals.includes(v)) return false;
		if (s === 1) inc.push(v);
	}
	if (inc.length === 0) return true;
	return mode === "all" ? inc.every((v) => vals.includes(v)) : inc.some((v) => vals.includes(v));
}

export function searchTokens(q: string): string[] {
	return q.toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesSearch(p: Paper, tokens: string[]): boolean {
	return tokens.every((t) => p.searchText.includes(t));
}

/** Papers passing all facets (except `skipFacet`), the search and the scope. */
export function filterPapers(papers: Paper[], f: FilterState, scope: Scope | null = null, skipFacet?: string): Paper[] {
	const tokens = searchTokens(f.search);
	const scopeSet = scope ? new Set(scope.keys) : null;
	const facets = Object.entries(f.facets).filter(([k, s]) => k !== skipFacet && Object.keys(s).length > 0);
	return papers.filter((p) => {
		if (scopeSet && !scopeSet.has(p.key)) return false;
		for (const [field, state] of facets) {
			if (!matchesFacet(p, field, state, modeOf(f, field))) return false;
		}
		return tokens.length === 0 || matchesSearch(p, tokens);
	});
}

/**
 * Count per value of `field` among the papers that pass all other active
 * filters (shop-style facet counts).
 */
export function facetCounts(papers: Paper[], f: FilterState, scope: Scope | null, field: string): Map<string, number> {
	const base = filterPapers(papers, f, scope, field);
	const counts = new Map<string, number>();
	const own = f.facets[field] ?? {};
	const mode = modeOf(f, field);
	// In AND mode the other included values of the same facet still restrict.
	const pool = mode === "all" ? base.filter((p) => matchesFacet(p, field, own, "all")) : base;
	for (const p of pool) {
		for (const v of p.values[field] ?? []) counts.set(v, (counts.get(v) ?? 0) + 1);
	}
	return counts;
}

/** Ordered value list of a field: schema order first, then other values by frequency. */
export function orderedValues(papers: Paper[], field: string, schemaOrder: string[] | undefined): string[] {
	const freq = new Map<string, number>();
	for (const p of papers) for (const v of p.values[field] ?? []) freq.set(v, (freq.get(v) ?? 0) + 1);
	const out = [...(schemaOrder ?? [])];
	const rest = [...freq.keys()].filter((v) => !out.includes(v));
	rest.sort((a, b) => (freq.get(b) ?? 0) - (freq.get(a) ?? 0) || a.localeCompare(b));
	const other = rest.indexOf("other");
	if (other >= 0) {
		rest.splice(other, 1);
		rest.push("other");
	}
	return [...out, ...rest];
}

/* ---------- state with events ---------- */

export type StoreEvent = "filter" | "selection" | "reference" | "data" | "tab";
type Listener = () => void;

/** Reference for the neighbours view: the planned paper or a corpus key. */
export const PLANNED_KEY = "__planned__";

export class Store {
	filter: FilterState = emptyFilter();
	scope: Scope | null = null;
	/** Paper shown in the detail panel. */
	selected: string | null = null;
	/** Reference of the neighbours view. */
	reference: string = PLANNED_KEY;
	private listeners = new Map<StoreEvent, Set<Listener>>();

	on(ev: StoreEvent, fn: Listener): () => void {
		const set = this.listeners.get(ev) ?? new Set<Listener>();
		set.add(fn);
		this.listeners.set(ev, set);
		return () => set.delete(fn);
	}

	emit(ev: StoreEvent): void {
		for (const fn of [...(this.listeners.get(ev) ?? [])]) fn();
	}

	clearListeners(): void {
		this.listeners.clear();
	}

	/** Cycle a facet value: neutral → must → must not → neutral. */
	cycleFacet(field: string, value: string): void {
		const st = { ...(this.filter.facets[field] ?? {}) };
		const cur = st[value];
		if (cur === undefined) st[value] = 1;
		else if (cur === 1) st[value] = -1;
		else delete st[value];
		this.filter.facets[field] = st;
		this.emit("filter");
	}

	setFacetValue(field: string, value: string, state: 1 | -1 | null): void {
		const st = { ...(this.filter.facets[field] ?? {}) };
		if (state === null) delete st[value];
		else st[value] = state;
		this.filter.facets[field] = st;
		this.emit("filter");
	}

	setMode(field: string, mode: "any" | "all"): void {
		this.filter.modes[field] = mode;
		this.emit("filter");
	}

	setSearch(q: string): void {
		this.filter.search = q;
		this.emit("filter");
	}

	setFilter(f: FilterState, scope: Scope | null = this.scope): void {
		this.filter = cloneFilter(f);
		this.scope = scope ? { label: scope.label, keys: [...scope.keys] } : null;
		this.emit("filter");
	}

	setScope(scope: Scope | null): void {
		this.scope = scope;
		this.emit("filter");
	}

	reset(): void {
		this.filter = emptyFilter();
		this.scope = null;
		this.emit("filter");
	}

	select(key: string | null): void {
		this.selected = key;
		this.emit("selection");
	}

	setReference(key: string): void {
		this.reference = key;
		this.emit("reference");
	}
}
