/* Minimal typings for the d3-force functions used by the graph (d3-force ships no types). */
declare module "d3-force" {
	interface Force<N> {
		(alpha: number): void;
		initialize?: (nodes: N[]) => void;
		strength(s: number | ((n: N) => number)): Force<N>;
	}
	interface PositionForce<N> extends Force<N> {
		x(v: number | ((n: N) => number)): PositionForce<N>;
		y(v: number | ((n: N) => number)): PositionForce<N>;
	}
	interface CollideForce<N> extends Force<N> {
		radius(r: number | ((n: N) => number)): CollideForce<N>;
	}
	export function forceX<N>(x?: number | ((n: N) => number)): PositionForce<N>;
	export function forceY<N>(y?: number | ((n: N) => number)): PositionForce<N>;
	export function forceCollide<N>(r?: number | ((n: N) => number)): CollideForce<N>;
}
