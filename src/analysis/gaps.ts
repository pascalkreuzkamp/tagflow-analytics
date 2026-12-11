import { compileQuery } from "../data/query";
import type { GapDef, GroupDef, Paper } from "../types";

export type GapStatus = "offen" | "dünn" | "besetzt" | "manuell" | "fehler";

export interface GapResult {
	gap: GapDef;
	status: GapStatus;
	hits: Paper[];
	context: Paper[] | null;
	/** Papers listed by hand in the config (resolved). */
	listed: Paper[];
	/** Listed keys not in the corpus. */
	missing: string[];
	error?: string;
}

export function gapStatus(n: number, t: { open: number; thin: number } | undefined): GapStatus {
	const th = t ?? { open: 0, thin: 2 };
	if (n <= th.open) return "offen";
	if (n <= th.thin) return "dünn";
	return "besetzt";
}

export function evaluateGap(gap: GapDef, papers: Paper[], groups: Record<string, GroupDef>, byKey: Map<string, Paper>): GapResult {
	const listed: Paper[] = [];
	const missing: string[] = [];
	for (const k of gap.papers ?? []) {
		const p = byKey.get(k);
		if (p) listed.push(p);
		else missing.push(k);
	}
	let context: Paper[] | null = null;
	try {
		if (gap.context_query) context = papers.filter(compileQuery(gap.context_query, groups));
		if (!gap.query) return { gap, status: "manuell", hits: listed, context, listed, missing };
		const hits = papers.filter(compileQuery(gap.query, groups));
		return { gap, status: gapStatus(hits.length, gap.thresholds), hits, context, listed, missing };
	} catch (e) {
		return { gap, status: "fehler", hits: [], context, listed, missing, error: e instanceof Error ? e.message : String(e) };
	}
}

export function evaluateGaps(gaps: GapDef[], papers: Paper[], groups: Record<string, GroupDef>, byKey: Map<string, Paper>): GapResult[] {
	return gaps.map((g) => evaluateGap(g, papers, groups, byKey));
}
