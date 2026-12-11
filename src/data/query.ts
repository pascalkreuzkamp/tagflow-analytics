import type { Corpus, GroupDef, Paper, Query } from "../types";
import { isInformative, resolveField } from "./fields";

export type Predicate = (p: Paper) => boolean;

export class QueryError extends Error {}

const OPS = ["in", "eq", "not_in", "exists"] as const;

function isObj(v: unknown): v is Record<string, unknown> {
	return !!v && typeof v === "object" && !Array.isArray(v);
}

/**
 * Compiles queries against a set of group definitions. Groups may reference
 * other groups; cycles and unknown names raise a QueryError.
 */
export class QueryCompiler {
	private cache = new Map<string, Predicate>();
	private resolving = new Set<string>();

	constructor(private groups: Record<string, GroupDef>) {}

	group(id: string): Predicate {
		const hit = this.cache.get(id);
		if (hit) return hit;
		const def = this.groups[id];
		if (!def) throw new QueryError(`unknown group "${id}"`);
		if (this.resolving.has(id)) throw new QueryError(`group "${id}" references itself`);
		this.resolving.add(id);
		try {
			const pred = this.compile(def as Query);
			this.cache.set(id, pred);
			return pred;
		} finally {
			this.resolving.delete(id);
		}
	}

	compile(q: Query | unknown): Predicate {
		if (!isObj(q)) throw new QueryError("condition must be an object");
		if ("all" in q || "any" in q || "none" in q) {
			const op = "all" in q ? "all" : "any" in q ? "any" : "none";
			const list = q[op];
			if (!Array.isArray(list)) throw new QueryError(`"${op}" must be a list`);
			const preds = list.map((x) => this.compile(x));
			if (op === "all") return (p) => preds.every((f) => f(p));
			if (op === "any") return (p) => preds.some((f) => f(p));
			return (p) => !preds.some((f) => f(p));
		}
		if ("group" in q) {
			if (typeof q.group !== "string") throw new QueryError('"group" must be a string');
			return this.group(q.group);
		}
		if ("field" in q) {
			if (typeof q.field !== "string") throw new QueryError('"field" must be a string');
			const field = resolveField(q.field);
			if (!field) throw new QueryError(`unknown field "${q.field}"`);
			const checks: Predicate[] = [];
			const values = (p: Paper) => p.match[field] ?? new Set<string>();
			if (q.in !== undefined) {
				if (!Array.isArray(q.in)) throw new QueryError(`"in" of ${q.field} must be a list`);
				const set = q.in.map(String);
				checks.push((p) => {
					const v = values(p);
					return set.some((x) => v.has(x));
				});
			}
			if (q.eq !== undefined) {
				const x = String(q.eq);
				checks.push((p) => values(p).has(x));
			}
			if (q.not_in !== undefined) {
				if (!Array.isArray(q.not_in)) throw new QueryError(`"not_in" of ${q.field} must be a list`);
				const set = q.not_in.map(String);
				checks.push((p) => {
					const v = values(p);
					return !set.some((x) => v.has(x));
				});
			}
			if (q.exists !== undefined) {
				const want = q.exists === true;
				// exists = at least one value other than none / not reported / not applicable
				checks.push((p) => (p.raw[field] ?? []).some(isInformative) === want);
			}
			if (checks.length === 0) {
				throw new QueryError(`condition on ${q.field} needs one of ${OPS.join(", ")}`);
			}
			return (p) => checks.every((f) => f(p));
		}
		throw new QueryError(`condition needs all, any, none, group or field: ${JSON.stringify(q)}`);
	}
}

/** Returns error messages for a query; empty when valid. */
export function validateQuery(q: unknown, groups: Record<string, GroupDef>): string[] {
	try {
		new QueryCompiler(groups).compile(q);
		return [];
	} catch (e) {
		return [e instanceof Error ? e.message : String(e)];
	}
}

/** Compile a query, or null for an invalid one. */
export function compileQuery(q: Query, groups: Record<string, GroupDef>): Predicate {
	return new QueryCompiler(groups).compile(q);
}

export function runQuery(papers: Paper[], q: Query, groups: Record<string, GroupDef>): Paper[] {
	const pred = compileQuery(q, groups);
	return papers.filter(pred);
}

/**
 * Set the "group" values of every paper. Invalid groups are skipped and
 * reported. Mutates the papers (group values are derived state).
 */
export function applyGroups(corpus: Corpus, groups: Record<string, GroupDef>): string[] {
	const errors: string[] = [];
	const compiler = new QueryCompiler(groups);
	const preds: [string, Predicate][] = [];
	for (const id of Object.keys(groups)) {
		try {
			preds.push([id, compiler.group(id)]);
		} catch (e) {
			errors.push(`group ${id}: ${e instanceof Error ? e.message : String(e)}`);
		}
	}
	for (const p of corpus.papers) {
		// group predicates must not see stale group values
		p.values.group = [];
		p.raw.group = [];
		p.match.group = new Set();
	}
	for (const p of corpus.papers) {
		const ids = preds.filter(([, f]) => f(p)).map(([id]) => id);
		p.values.group = ids;
		p.raw.group = ids;
		p.match.group = new Set(ids);
	}
	corpus.order.group = Object.keys(groups);
	return errors;
}
