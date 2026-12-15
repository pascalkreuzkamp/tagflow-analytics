/**
 * Nearest papers to a reference (the planned paper or a corpus paper):
 * reference profile, ranking by weighted Jaccard similarity and the coverage
 * of the reference's values. Shared by the Neighbors tab and the code block.
 */
import { FIELD_BY_ID, OTHER, isInformative, profileFields, resolveField, schemaField } from "../data/fields";
import { PLANNED_KEY } from "../data/store";
import type { Corpus, Paper, PlannedPaper } from "../types";
import { COVERAGE_SYMBOL, Coverage, coverage } from "./cooccurrence";
import { SimItem, WeightedField, normalizeProfile, paperItem, profileItem, similarity, topicCodeOf } from "./similarity";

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

/**
 * Values of the planned profile that cannot match any paper: unknown fields,
 * values that are neither in the field's value list nor coded in any paper
 * (typos, or a value split at its commas in a YAML [a, b] list), and a topic
 * no paper has. One message each.
 */
export function profileProblems(planned: PlannedPaper, papers: Paper[]): string[] {
	const out: string[] = [];
	for (const f of Object.keys(planned.values)) if (!resolveField(f)) out.push(`unknown field "${f}"`);
	const profile = normalizeProfile(planned);
	for (const [id, vals] of Object.entries(profile)) {
		if (id === "topic") continue;
		const known = new Set([...(schemaField(id)?.values ?? []), ...papers.flatMap((p) => p.values[id] ?? [])]);
		const short = FIELD_BY_ID.get(id)?.short ?? id;
		for (const v of vals) {
			if (known.has(v)) continue;
			const hint = /[(]/.test(v) !== /[)]/.test(v) ? " (split at a comma? Put the value in quotes)" : "";
			out.push(`${short}: "${v}" is no value of the field and occurs in no paper${hint}`);
		}
	}
	if (planned.topic) {
		const code = topicCodeOf(planned.topic);
		if (!papers.some((p) => p.topicCode === code || p.topic === planned.topic)) out.push(`topic "${planned.topic}" occurs in no paper`);
	}
	return out;
}
