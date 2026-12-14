import { OTHER, categoricalFields, isInformative, resolveField, valueCode } from "../data/fields";
import type { Paper, PlannedPaper } from "../types";

/** Feature sets of one item (paper or planned profile) per canonical field id. */
export interface SimItem {
	key: string;
	topicCode: string;
	sets: Record<string, Set<string>>;
}

export interface WeightedField {
	field: string;
	weight: number;
}

/** Resolve the weight map of the config (aliases allowed) to canonical fields. */
export function resolveWeights(weights: Record<string, number>): WeightedField[] {
	const out: WeightedField[] = [];
	if (Object.keys(weights).length === 0) {
		return ["topic", ...categoricalFields({ matrix: true })].map((field) => ({ field, weight: 1 }));
	}
	for (const [f, w] of Object.entries(weights)) {
		const id = resolveField(f);
		if (id && w > 0 && !out.some((x) => x.field === id)) out.push({ field: id, weight: w });
	}
	return out;
}

/** Values that may match: no none / not reported / not applicable, no collapsed "other". */
function usable(values: string[]): Set<string> {
	return new Set(values.filter((v) => v !== OTHER && isInformative(v)));
}

export function paperItem(p: Paper, fields: WeightedField[]): SimItem {
	const sets: Record<string, Set<string>> = {};
	for (const { field } of fields) {
		sets[field] = field === "topic" ? new Set(p.topicCode ? [p.topicCode] : []) : usable(p.values[field] ?? []);
	}
	return { key: p.key, topicCode: p.topicCode, sets };
}

/** Normalise the planned profile: resolve aliases, prefix codes, topic to its code. */
export function normalizeProfile(planned: PlannedPaper): Record<string, string[]> {
	const out: Record<string, string[]> = {};
	for (const [f, vals] of Object.entries(planned.values)) {
		const id = resolveField(f);
		if (!id) continue;
		const list = vals.map((v) => valueCode(id, v) ?? v);
		out[id] = [...new Set([...(out[id] ?? []), ...list])];
	}
	if (planned.topic) out.topic = [planned.topic];
	return out;
}

export function topicCodeOf(topic: string): string {
	const m = /^([A-Z]\d+)\b/.exec(topic.trim());
	return m ? m[1] : topic.trim();
}

export function profileItem(key: string, planned: PlannedPaper, fields: WeightedField[]): SimItem {
	const prof = normalizeProfile(planned);
	const sets: Record<string, Set<string>> = {};
	const topicCode = planned.topic ? topicCodeOf(planned.topic) : "";
	for (const { field } of fields) {
		sets[field] = field === "topic" ? new Set(topicCode ? [topicCode] : []) : usable(prof[field] ?? []);
	}
	return { key, topicCode, sets };
}

function jaccard(a: Set<string>, b: Set<string>): number {
	if (a.size === 0 || b.size === 0) return 0;
	let inter = 0;
	for (const x of a) if (b.has(x)) inter++;
	return inter / (a.size + b.size - inter);
}

/**
 * Weighted Jaccard similarity. The denominator is the total weight, so a
 * dimension where both items have no usable value contributes 0 (absence is
 * no match).
 */
export function similarity(a: SimItem, b: SimItem, fields: WeightedField[]): number {
	let num = 0;
	let den = 0;
	for (const { field, weight } of fields) {
		den += weight;
		num += weight * jaccard(a.sets[field], b.sets[field]);
	}
	return den > 0 ? num / den : 0;
}

export class SimilarityMatrix {
	readonly n: number;
	readonly values: Float32Array;
	readonly index: Map<string, number>;

	constructor(readonly items: SimItem[], fields: WeightedField[]) {
		this.n = items.length;
		this.values = new Float32Array(this.n * this.n);
		this.index = new Map(items.map((it, i) => [it.key, i]));
		for (let i = 0; i < this.n; i++) {
			this.values[i * this.n + i] = 1;
			for (let j = i + 1; j < this.n; j++) {
				const s = similarity(items[i], items[j], fields);
				this.values[i * this.n + j] = s;
				this.values[j * this.n + i] = s;
			}
		}
	}

	get(i: number, j: number): number {
		return this.values[i * this.n + j];
	}

	byKey(a: string, b: string): number {
		const i = this.index.get(a);
		const j = this.index.get(b);
		return i === undefined || j === undefined ? 0 : this.get(i, j);
	}

	/** k most similar items (descending, ties by key), optional minimum similarity. */
	neighbors(i: number, k: number, minSim = 0, allowed?: (j: number) => boolean): { index: number; sim: number }[] {
		const out: { index: number; sim: number }[] = [];
		for (let j = 0; j < this.n; j++) {
			if (j === i || (allowed && !allowed(j))) continue;
			const s = this.get(i, j);
			if (s >= minSim && s > 0) out.push({ index: j, sim: s });
		}
		out.sort((a, b) => b.sim - a.sim || this.items[a.index].key.localeCompare(this.items[b.index].key));
		return out.slice(0, k);
	}
}

export interface SimEdge {
	source: string;
	target: string;
	sim: number;
}

/** Union of every item's k strongest edges above minSim (undirected, deduplicated). */
export function knnEdges(m: SimilarityMatrix, k: number, minSim: number, allowed?: (i: number) => boolean): SimEdge[] {
	const seen = new Map<string, SimEdge>();
	for (let i = 0; i < m.n; i++) {
		if (allowed && !allowed(i)) continue;
		for (const { index: j, sim } of m.neighbors(i, k, minSim, allowed)) {
			const a = m.items[i].key;
			const b = m.items[j].key;
			const id = a < b ? `${a}|${b}` : `${b}|${a}`;
			if (!seen.has(id)) seen.set(id, { source: a, target: b, sim });
		}
	}
	return [...seen.values()];
}

/** Papers whose k neighbours mostly belong to other topics. Returns key → foreign share. */
export function findBridges(m: SimilarityMatrix, k: number, minSim: number, threshold: number, allowed?: (i: number) => boolean): Map<string, number> {
	const out = new Map<string, number>();
	for (let i = 0; i < m.n; i++) {
		const it = m.items[i];
		if (!it.topicCode || (allowed && !allowed(i))) continue;
		const nb = m.neighbors(i, k, minSim, allowed).filter((x) => m.items[x.index].topicCode);
		if (nb.length < 2) continue;
		const foreign = nb.filter((x) => m.items[x.index].topicCode !== it.topicCode).length / nb.length;
		if (foreign >= threshold) out.set(it.key, foreign);
	}
	return out;
}

/**
 * Weighted label propagation, deterministic (fixed order, ties to the
 * smallest label). Returns cluster index per node, renumbered by size.
 */
export function labelPropagation(nodes: string[], edges: SimEdge[], maxIter = 50): Map<string, number> {
	const idx = new Map(nodes.map((k, i) => [k, i]));
	const adj: { j: number; w: number }[][] = nodes.map(() => []);
	for (const e of edges) {
		const a = idx.get(e.source);
		const b = idx.get(e.target);
		if (a === undefined || b === undefined) continue;
		adj[a].push({ j: b, w: e.sim });
		adj[b].push({ j: a, w: e.sim });
	}
	const label = nodes.map((_, i) => i);
	const order = nodes.map((_, i) => i).sort((a, b) => nodes[a].localeCompare(nodes[b]));
	for (let it = 0; it < maxIter; it++) {
		let changed = false;
		for (const i of order) {
			if (adj[i].length === 0) continue;
			const score = new Map<number, number>();
			for (const { j, w } of adj[i]) score.set(label[j], (score.get(label[j]) ?? 0) + w);
			let best = label[i];
			let bestScore = score.get(best) ?? -1;
			for (const [l, s] of score) {
				if (s > bestScore + 1e-9 || (Math.abs(s - bestScore) <= 1e-9 && l < best)) {
					best = l;
					bestScore = s;
				}
			}
			if (best !== label[i]) {
				label[i] = best;
				changed = true;
			}
		}
		if (!changed) break;
	}
	const size = new Map<number, number>();
	for (const l of label) size.set(l, (size.get(l) ?? 0) + 1);
	const ranked = [...size.keys()].sort((a, b) => (size.get(b) ?? 0) - (size.get(a) ?? 0) || a - b);
	const renum = new Map(ranked.map((l, i) => [l, i]));
	return new Map(nodes.map((k, i) => [k, renum.get(label[i]) ?? 0]));
}

export interface ClusterFeature {
	field: string;
	value: string;
	count: number;
	share: number;
	/** Share in cluster divided by share in all papers. */
	lift: number;
}

/** Most characteristic values of a cluster: frequent inside and over-represented against the corpus. */
export function clusterProfile(members: Paper[], all: Paper[], fields: string[], limit = 10): ClusterFeature[] {
	if (members.length === 0) return [];
	const out: ClusterFeature[] = [];
	for (const field of fields) {
		const inC = new Map<string, number>();
		const inAll = new Map<string, number>();
		for (const p of members) for (const v of p.values[field] ?? []) inC.set(v, (inC.get(v) ?? 0) + 1);
		for (const p of all) for (const v of p.values[field] ?? []) inAll.set(v, (inAll.get(v) ?? 0) + 1);
		for (const [v, c] of inC) {
			if (v === OTHER || !isInformative(v)) continue;
			const share = c / members.length;
			const base = (inAll.get(v) ?? 1) / all.length;
			if (share >= 0.4) out.push({ field, value: v, count: c, share, lift: share / base });
		}
	}
	out.sort((a, b) => b.share * Math.log2(1 + b.lift) - a.share * Math.log2(1 + a.lift));
	return out.slice(0, limit);
}

/** Values two items share per weighted field (what makes them similar). */
export function sharedValues(a: SimItem, b: SimItem, fields: WeightedField[]): { field: string; values: string[] }[] {
	const out: { field: string; values: string[] }[] = [];
	for (const { field } of fields) {
		const vals = [...(a.sets[field] ?? [])].filter((v) => b.sets[field]?.has(v));
		if (vals.length) out.push({ field, values: vals });
	}
	return out;
}
