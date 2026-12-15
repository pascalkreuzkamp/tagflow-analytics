/**
 * Nearest papers to a reference (the planned paper or a corpus paper):
 * reference profile, ranking by weighted Jaccard similarity and the coverage
 * of the reference's values. Shared by the Neighbors tab and the code block.
 */
import { OTHER, isInformative, profileFields, resolveField } from "../data/fields";
import { PLANNED_KEY } from "../data/store";
import type { Corpus, Paper, PlannedPaper } from "../types";
import { COVERAGE_SYMBOL, Coverage, coverage } from "./cooccurrence";
import { SimItem, WeightedField, normalizeProfile, paperItem, profileItem, similarity } from "./similarity";

export interface Reference {
	label: string;
	/** Canonical field id → usable values. */
	profile: Record<string, string[]>;
	paper: Paper | null;
}

export interface Neighbor {
	paper: Paper;
	sim: number;
}

/** Profile of the reference: the planned paper (PLANNED_KEY) or a corpus paper; null if the key is unknown. */
export function referenceOf(ref: string, corpus: Corpus, planned: PlannedPaper): Reference | null {
	if (ref === PLANNED_KEY) {
		const profile = normalizeProfile(planned);
		delete profile.topic;
		return { label: planned.label, profile, paper: null };
	}
	const p = corpus.byKey.get(ref);
	if (!p) return null;
	const profile: Record<string, string[]> = {};
	for (const short of profileFields()) {
		const id = resolveField(short) as string;
		const vals = (p.values[id] ?? []).filter((v) => v !== OTHER && isInformative(v));
		if (vals.length) profile[id] = vals;
	}
	return { label: `${p.shortName} (${p.key})`, profile, paper: p };
}

/** Similarity item of the reference, as the similarity matrix builds it. */
export function referenceItem(ref: string, corpus: Corpus, planned: PlannedPaper, fields: WeightedField[]): SimItem | null {
	if (ref === PLANNED_KEY) return profileItem(PLANNED_KEY, planned, fields);
	const p = corpus.byKey.get(ref);
	return p ? paperItem(p, fields) : null;
}

/** The k most similar candidates (descending, ties by key); the reference itself and similarity 0 are left out. */
export function nearestPapers(item: SimItem, candidates: Paper[], fields: WeightedField[], k: number): Neighbor[] {
	return candidates
		.filter((p) => p.key !== item.key)
		.map((paper) => ({ paper, sim: similarity(item, paperItem(paper, fields), fields) }))
		.filter((n) => n.sim > 0)
		.sort((a, b) => b.sim - a.sim || a.paper.key.localeCompare(b.paper.key))
		.slice(0, k);
}

/** Fields of the profile table: profile fields in schema order where the reference has values. */
export function coverageColumns(ref: Reference): string[] {
	return profileFields()
		.map((s) => resolveField(s) as string)
		.filter((id) => (ref.profile[id] ?? []).length > 0);
}

/** How far one neighbour covers the reference's values in one field; null if the reference has none there. */
export function coverageOf(ref: Reference, paper: Paper, field: string): Coverage | null {
	return coverage(ref.profile[field] ?? [], paper.values[field] ?? []);
}

/** ✓ / ◐ / ✗, or "" if the reference has no usable value in the field. */
export function coverageSymbol(ref: Reference, paper: Paper, field: string): string {
	const cov = coverageOf(ref, paper, field);
	return cov ? COVERAGE_SYMBOL[cov] : "";
}
