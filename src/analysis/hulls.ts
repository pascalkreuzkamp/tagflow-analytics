import { OTHER, isInformative } from "../data/fields";
import type { Paper } from "../types";

export interface Point {
	x: number;
	y: number;
}

/** Convex hull (Andrew's monotone chain), counter-clockwise, no duplicate end point. */
export function convexHull(points: Point[]): Point[] {
	const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
	if (pts.length <= 2) return pts;
	const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
	const lower: Point[] = [];
	for (const p of pts) {
		while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
		lower.push(p);
	}
	const upper: Point[] = [];
	for (let i = pts.length - 1; i >= 0; i--) {
		const p = pts[i];
		while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
		upper.push(p);
	}
	return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export interface Bubble {
	/** Value of the field (or cluster index as string). */
	value: string;
	keys: string[];
}

/**
 * Groups of papers sharing a value of `field` (multi-valued fields: a paper
 * can sit in several bubbles). Only usable values with at least `minSize`
 * papers, the `max` largest first.
 */
export function bubbleGroups(papers: Paper[], field: string, minSize: number, max: number, clusterOf?: Map<string, number>): Bubble[] {
	const by = new Map<string, string[]>();
	for (const p of papers) {
		const vals = field === "cluster" ? (clusterOf?.has(p.key) ? [String(clusterOf.get(p.key))] : []) : p.values[field] ?? [];
		for (const v of vals) {
			if (field !== "cluster" && (v === OTHER || !isInformative(v))) continue;
			const arr = by.get(v) ?? [];
			arr.push(p.key);
			by.set(v, arr);
		}
	}
	return [...by.entries()]
		.filter(([, keys]) => keys.length >= minSize)
		.sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
		.slice(0, max)
		.map(([value, keys]) => ({ value, keys }));
}

export interface Circle {
	x: number;
	y: number;
	r: number;
	/** Indices of the points left outside (far from the group's core). */
	outliers: number[];
}

function median(xs: number[]): number {
	const s = [...xs].sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Round bubble around the core of a group: centre from the median position,
 * points much farther out than the typical member stay outside, so one
 * stray paper does not blow the bubble up. `pts[i].r` is the node radius.
 */
export function bubbleCircle(pts: (Point & { r?: number })[], pad: number, spread = 2.2, minCore = 40): Circle | null {
	if (pts.length === 0) return null;
	const mx = median(pts.map((p) => p.x));
	const my = median(pts.map((p) => p.y));
	const d = pts.map((p) => Math.hypot(p.x - mx, p.y - my));
	const limit = Math.max(median(d) * spread, minCore);
	const core = pts.map((_, i) => i).filter((i) => d[i] <= limit);
	const x = core.reduce((a, i) => a + pts[i].x, 0) / core.length;
	const y = core.reduce((a, i) => a + pts[i].y, 0) / core.length;
	const r = Math.max(...core.map((i) => Math.hypot(pts[i].x - x, pts[i].y - y) + (pts[i].r ?? 0))) + pad;
	return { x, y, r, outliers: pts.map((_, i) => i).filter((i) => d[i] > limit) };
}
