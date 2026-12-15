import { OTHER, isInformative } from "../data/fields";
import type { Paper } from "../types";

export interface ProfileValue {
	field: string;
	value: string;
	/** Papers having this value. */
	count: number;
}

export interface ZeroCombination {
	values: ProfileValue[];
	/** Smallest single frequency of the combined values (sort key). */
	minCount: number;
}

export type Coverage = "full" | "partial" | "none";

/** ✓ every profile value present, ◐ some, ✗ none. Null when the profile has no value for the field. */
export function coverage(profile: string[], paper: string[]): Coverage | null {
	const want = profile.filter((v) => v !== OTHER && isInformative(v));
	if (want.length === 0) return null;
	const have = new Set(paper);
	const n = want.filter((v) => have.has(v)).length;
	if (n === want.length) return "full";
	return n > 0 ? "partial" : "none";
}

export const COVERAGE_SYMBOL: Record<Coverage, string> = { full: "✓", partial: "◐", none: "✗" };

function hasValue(p: Paper, field: string, value: string): boolean {
	return p.match[field]?.has(value) ?? false;
}

/** Profile values with their single frequency in the corpus (only usable values). */
export function profileValues(profile: Record<string, string[]>, papers: Paper[]): ProfileValue[] {
	const out: ProfileValue[] = [];
	for (const [field, vals] of Object.entries(profile)) {
		for (const value of vals) {
			if (value === OTHER || !isInformative(value)) continue;
			out.push({ field, value, count: papers.filter((p) => hasValue(p, field, value)).length });
		}
	}
	return out;
}

function keySets(values: ProfileValue[], papers: Paper[]): Set<number>[] {
	return values.map((v) => new Set(papers.map((p, i) => (hasValue(p, v.field, v.value) ? i : -1)).filter((i) => i >= 0)));
}

function interSize(sets: Set<number>[]): number {
	const [first, ...rest] = [...sets].sort((a, b) => a.size - b.size);
	let n = 0;
	for (const x of first) if (rest.every((s) => s.has(x))) n++;
	return n;
}

/**
 * "Was kein Nachbar abdeckt": pairs of profile values from different
 * dimensions that no paper has together. Values that never occur at all are
 * reported separately (they make every pair trivially empty). Sorted so that
 * frequent single values that never co-occur come first.
 */
export function uncoveredCombinations(
	values: ProfileValue[],
	papers: Paper[],
	withTriples = true,
	maxTriples = 30
): { absent: ProfileValue[]; pairs: ZeroCombination[]; triples: ZeroCombination[] } {
	const absent = values.filter((v) => v.count === 0);
	const present = values.filter((v) => v.count > 0);
	const sets = keySets(present, papers);
	const pairCount = new Map<string, number>();
	const pairs: ZeroCombination[] = [];
	for (let i = 0; i < present.length; i++) {
		for (let j = i + 1; j < present.length; j++) {
			if (present[i].field === present[j].field) continue;
			const n = interSize([sets[i], sets[j]]);
			pairCount.set(`${i}|${j}`, n);
			if (n === 0) {
				pairs.push({ values: [present[i], present[j]], minCount: Math.min(present[i].count, present[j].count) });
			}
		}
	}
	const rank = (a: ZeroCombination, b: ZeroCombination) =>
		b.minCount - a.minCount ||
		b.values.reduce((s, v) => s * v.count, 1) - a.values.reduce((s, v) => s * v.count, 1);
	pairs.sort(rank);

	const triples: ZeroCombination[] = [];
	if (withTriples) {
		for (let i = 0; i < present.length; i++) {
			for (let j = i + 1; j < present.length; j++) {
				if (!(pairCount.get(`${i}|${j}`) ?? 0)) continue;
				for (let k = j + 1; k < present.length; k++) {
					const fs = new Set([present[i].field, present[j].field, present[k].field]);
					if (fs.size < 3) continue;
					// minimal: every pair exists, the triple does not
					if (!(pairCount.get(`${i}|${k}`) ?? 0) || !(pairCount.get(`${j}|${k}`) ?? 0)) continue;
					if (interSize([sets[i], sets[j], sets[k]]) === 0) {
						const vs = [present[i], present[j], present[k]];
						triples.push({ values: vs, minCount: Math.min(...vs.map((v) => v.count)) });
					}
				}
			}
		}
		triples.sort(rank);
	}
	return { absent, pairs, triples: triples.slice(0, maxTriples) };
}
