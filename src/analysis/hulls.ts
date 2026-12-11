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
