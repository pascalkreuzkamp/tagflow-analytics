import type { Paper } from "../types";

export interface Timeline {
	/** Bucket ids: "YYYY-MM", or "YYYY-xx" for papers with year only (placed after December). */
	buckets: string[];
	series: string[];
	/** counts[series][bucket] — multi-valued papers count once per series value. */
	counts: number[][];
	/** Distinct papers per bucket. */
	totals: number[];
	undated: number;
	yearOnly: number;
}

export function bucketOf(p: Paper, granularity: "month" | "year"): string | null {
	if (p.year === null) return null;
	if (granularity === "year") return String(p.year);
	return p.month ?? `${p.year}-xx`;
}

export function bucketLabel(b: string): string {
	if (/^\d{4}-xx$/.test(b)) return `${b.slice(0, 4)} o. M.`;
	const m = /^(\d{4})-(\d{2})$/.exec(b);
	if (!m) return b;
	const names = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
	return `${names[Number(m[2]) - 1]} ${m[1].slice(2)}`;
}

/** Fill missing months between the first and last dated month. */
function fillMonths(buckets: string[]): string[] {
	const months = buckets.filter((b) => /^\d{4}-\d{2}$/.test(b)).sort();
	if (months.length === 0) return [...buckets].sort();
	const out = new Set(buckets);
	let [y, m] = months[0].split("-").map(Number);
	const [ly, lm] = months[months.length - 1].split("-").map(Number);
	while (y < ly || (y === ly && m <= lm)) {
		out.add(`${y}-${String(m).padStart(2, "0")}`);
		m++;
		if (m > 12) {
			m = 1;
			y++;
		}
	}
	return [...out].sort();
}

export function timeline(papers: Paper[], field: string, seriesOrder: string[], granularity: "month" | "year", fromYear?: number): Timeline {
	const bucketSet = new Set<string>();
	let undated = 0;
	let yearOnly = 0;
	const dated: [Paper, string][] = [];
	for (const p of papers) {
		const b = bucketOf(p, granularity);
		if (b === null) {
			undated++;
			continue;
		}
		if (fromYear && p.year !== null && p.year < fromYear) continue;
		if (granularity === "month" && b.endsWith("-xx")) yearOnly++;
		bucketSet.add(b);
		dated.push([p, b]);
	}
	const buckets = granularity === "month" ? fillMonths([...bucketSet]) : [...bucketSet].sort();
	const bIdx = new Map(buckets.map((b, i) => [b, i]));
	const present = new Set(dated.flatMap(([p]) => p.values[field] ?? []));
	const series = seriesOrder.filter((s) => present.has(s));
	const sIdx = new Map(series.map((s, i) => [s, i]));
	const counts = series.map(() => buckets.map(() => 0));
	const totals = buckets.map(() => 0);
	for (const [p, b] of dated) {
		const bi = bIdx.get(b) as number;
		totals[bi]++;
		for (const v of p.values[field] ?? []) {
			const si = sIdx.get(v);
			if (si !== undefined) counts[si][bi]++;
		}
	}
	return { buckets, series, counts, totals, undated, yearOnly };
}
