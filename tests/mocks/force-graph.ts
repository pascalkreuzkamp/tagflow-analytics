/* Fake force-graph: records data and paints every node and link once on a recording context. */
type Fn = (...a: unknown[]) => unknown;

function fakeCtx(): CanvasRenderingContext2D {
	const noop = () => undefined;
	return new Proxy({} as Record<string, unknown>, {
		get: (t, k) => (k in t ? t[k as string] : noop),
		set: (t, k, v) => {
			t[k as string] = v;
			return true;
		},
	}) as unknown as CanvasRenderingContext2D;
}

export default class ForceGraph {
	static last: ForceGraph | null = null;
	private props: Record<string, unknown> = {};
	private data: { nodes: Record<string, unknown>[]; links: Record<string, unknown>[] } = { nodes: [], links: [] };
	private forces: Record<string, Record<string, Fn>> = {};
	constructor(_el: HTMLElement) {
		ForceGraph.last = this;
		const chain = (): Record<string, Fn> => {
			const f: Record<string, Fn> = {};
			for (const k of ["strength", "distance"]) f[k] = () => f;
			return f;
		};
		this.forces = { link: chain(), charge: chain() };
		const self = new Proxy(this, {
			get: (t, k: string) => {
				if (k in t) return (t as unknown as Record<string, unknown>)[k];
				return (...args: unknown[]) => {
					if (args.length === 0) return t.props[k] ?? 1;
					t.props[k] = args[0];
					return t.self;
				};
			},
		});
		this.self = self;
		return self;
	}
	private self: ForceGraph = this;
	private get proxy() {
		return this.self;
	}
	d3Force(name: string) {
		return this.forces[name];
	}
	graphData(d?: { nodes: Record<string, unknown>[]; links: Record<string, unknown>[] }) {
		if (!d) return this.data;
		const byId = new Map(d.nodes.map((n, i) => [n.id, Object.assign(n, { x: n.x ?? i, y: n.y ?? i })]));
		for (const l of d.links) {
			if (typeof l.source === "string") l.source = byId.get(l.source);
			if (typeof l.target === "string") l.target = byId.get(l.target);
		}
		this.data = d;
		this.paint();
		return this.proxy;
	}
	paint() {
		const c = fakeCtx();
		const node = this.props.nodeCanvasObject as Fn | undefined;
		const link = this.props.linkCanvasObject as Fn | undefined;
		(this.props.onRenderFramePre as Fn | undefined)?.(c, 1);
		for (const l of this.data.links) link?.(l, c, 1);
		for (const n of this.data.nodes) node?.(n, c, 3);
	}
	zoom(k?: number) {
		if (k === undefined) return 1;
		this.paint();
		return this.proxy;
	}
	pauseAnimation() {
		return this.proxy;
	}
	_destructor() {}
}
