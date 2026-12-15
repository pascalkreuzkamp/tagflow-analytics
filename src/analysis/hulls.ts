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

function median(xs: number[]): number {
	const s = [...xs].sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface BubbleShape {
	/** Convex hull of the core members. */
	hull: Point[];
	/** Per hull vertex: angles of the outward normals of the incoming and outgoing edge (the corner arc). */
	corners: { from: number; to: number }[];
	/** Direction for canvas arc(): true = anticlockwise. */
	anticlockwise: boolean;
	pad: number;
	centre: Point;
	/** Top of the shape (for the name). */
	top: Point;
	/** Indices of the points left outside (far from the group's core). */
	outliers: number[];
}

/**
 * Bubble around the core of a group: the convex hull of the core members,
 * grown by `pad` with round corners (hull ⊕ circle). Points much farther
 * from the median position than the typical member stay outside, so one
 * stray paper does not stretch the bubble across the graph.
 */
export function bubbleShape(pts: Point[], pad: number, spread = 2.2, minCore = 40): BubbleShape | null {
	if (pts.length === 0) return null;
	const mx = median(pts.map((p) => p.x));
	const my = median(pts.map((p) => p.y));
	const d = pts.map((p) => Math.hypot(p.x - mx, p.y - my));
	const limit = Math.max(median(d) * spread, minCore);
	const core = pts.filter((_, i) => d[i] <= limit);
	const outliers = pts.map((_, i) => i).filter((i) => d[i] > limit);
	const hull = convexHull(core);
	const centre = { x: core.reduce((a, p) => a + p.x, 0) / core.length, y: core.reduce((a, p) => a + p.y, 0) / core.length };
	const top = hull.reduce((a, p) => (p.y < a.y ? p : a), hull[0]);
	if (hull.length < 2) {
		return { hull, corners: [{ from: 0, to: 2 * Math.PI }], anticlockwise: false, pad, centre, top: { x: top.x, y: top.y - pad }, outliers };
	}
	// signed area: > 0 means the outward normal angle grows along the hull
	let area = 0;
	hull.forEach((p, i) => {
		const q = hull[(i + 1) % hull.length];
		area += p.x * q.y - q.x * p.y;
	});
	const ccwMath = area >= 0;
	const normal = (a: Point, b: Point) => {
		// outward normal of edge a→b
		const nx = ccwMath ? b.y - a.y : a.y - b.y;
		const ny = ccwMath ? a.x - b.x : b.x - a.x;
		return Math.atan2(ny, nx);
	};
	const n = hull.length;
	const edge = hull.map((p, i) => normal(p, hull[(i + 1) % n]));
	const corners = hull.map((_, i) => ({ from: edge[(i - 1 + n) % n], to: edge[i] }));
	return { hull, corners, anticlockwise: !ccwMath, pad, centre, top: { x: top.x, y: top.y - pad }, outliers };
}
