import ForceGraph from "force-graph";
import { forceCollide, forceX, forceY } from "d3-force";
import { EventRef, Notice } from "obsidian";
import { Bubble, bubbleGroups, bubbleShape } from "../analysis/hulls";
import { clusterProfile, findBridges, knnEdges, labelPropagation, normalizeProfile, sharedValues } from "../analysis/similarity";
import { FIELDS, FIELD_BY_ID, OTHER, clusterFields, isInformative } from "../data/fields";
import { PLANNED_KEY, orderedValues } from "../data/store";
import type { Paper } from "../types";
import { ViewContext, button, checkbox, copyToClipboard, fieldLabel, labelled, readingConfig, select, setTopicIdx, slider, valueLabel } from "./common";
import { STATE_LABELS, readingState } from "../analysis/reading";
import { topicCode } from "../data/loader";
import type { Tab, UpdateReason } from "./ResearchView";
import { Palette, SHAPES, Shape, drawShape, readPalette, shapeOf } from "./graphDraw";
import { assignViewState, pickViewState } from "./viewState";

type Mode = "sim" | "bipartite" | "cite";

interface GNode {
	id: string;
	kind: "paper" | "value" | "planned";
	paper?: Paper;
	label: string;
	field?: string;
	value?: string;
	count?: number;
	x?: number;
	y?: number;
}

interface GLink {
	source: string | GNode;
	target: string | GNode;
	kind: "sim" | "cite" | "member";
	sim: number;
}


function endId(e: string | GNode): string {
	return typeof e === "string" ? e : e.id;
}

/** Graph of papers: similarity (kNN), bipartite paper ↔ values, citations. */
export class GraphTab implements Tab {
	private el!: HTMLElement;
	private canvasEl!: HTMLElement;
	private legendEl!: HTMLElement;
	private graph: ForceGraph<GNode, GLink> | null = null;
	private nodes = new Map<string, GNode>();
	private links: GLink[] = [];
	private palette: Palette | null = null;
	private resize: ResizeObserver | null = null;
	private cssRef: EventRef | null = null;
	private hover: GNode | null = null;
	private lastClick = { id: "", t: 0 };
	private inFilter = new Set<string>();
	private bridges = new Map<string, number>();
	private clusterOf = new Map<string, number>();
	private degree = new Map<string, number>();
	private built = false;

	private mode: Mode = "sim";
	private dim = "D4_efficiency_method";
	private citeLayer = false;
	private colorBy: "topic" | "cluster" | "reading" | "ai" = "topic";
	private highlight = "";
	private outside: "dim" | "remove" = "dim";
	private size: "uniform" | "citations" | "degree" | "ai" = "uniform";
	private showBridges = true;
	private showPlanned = true;
	/** Bubbles around papers sharing a value: "" = off, "cluster", or a field id. */
	private bubbleField = "";
	private bubbleMin = 3;
	private bubbleMax = 10;
	private bubbles: Bubble[] = [];
	/** Pull bubble members together. */
	private bubblePull = true;
	private legendOpen = true;
	/** Layout grouping: free (similarity only) or pulled towards group centres. */
	private arrange: "free" | "topic" | "axis" | "cluster" = "topic";
	/** Field whose first five values give the node shape ("" = none). */
	private shapeField: string | null = null;
	/** Edges: all, or only those of the focused paper. */
	private edgeMode: "all" | "focus" = "all";
	private adj = new Map<string, Map<string, GLink>>();
	private hoverLink: GLink | null = null;
	private cardEl!: HTMLElement;
	private cardFor = "";
	private groupCentres = new Map<string, { x: number; y: number }>();
	private k: number;
	private minSim: number;

	constructor(private ctx: ViewContext) {
		this.k = ctx.plugin.settings.graphK;
		this.minSim = ctx.plugin.settings.graphMinSimilarity;
	}

	mount(el: HTMLElement) {
		this.el = el;
		this.cssRef = this.ctx.app.workspace.on("css-change", () => {
			this.palette = null;
			this.repaint();
		});
	}

	destroy() {
		this.resize?.disconnect();
		if (this.cssRef) this.ctx.app.workspace.offref(this.cssRef);
		this.graph?.pauseAnimation();
		this.graph?._destructor();
		this.graph = null;
		this.ctx.clusters = null;
	}

	private static readonly VIEW_KEYS = [
		"mode", "dim", "citeLayer", "colorBy", "highlight", "outside", "size", "showBridges", "showPlanned",
		"bubbleField", "bubbleMin", "bubbleMax", "bubblePull", "legendOpen", "arrange", "shapeField", "edgeMode", "k", "minSim",
	] as const;

	getViewState(): Record<string, unknown> {
		return pickViewState(this, [...GraphTab.VIEW_KEYS] as never[]);
	}

	setViewState(state: Record<string, unknown>) {
		assignViewState(this, [...GraphTab.VIEW_KEYS] as never[], state);
		if (!this.built) return; // the first update builds with these settings
		this.renderToolbar();
		this.rebuild();
	}

	update(reason: UpdateReason) {
		if (!this.built) {
			this.renderShell();
			this.rebuild();
			return;
		}
		if (reason === "data") {
			this.renderToolbar();
			this.rebuild();
		} else if (reason === "filter") {
			if (this.outside === "remove") this.rebuild();
			else {
				this.updateFilterSet();
				this.updateBubbles();
			}
		} else if (reason === "selection") {
			const key = this.ctx.store.selected;
			const n = key ? this.nodes.get(key) : undefined;
			if (n && n.x !== undefined && n.y !== undefined) this.graph?.centerAt(n.x, n.y, 400);
			this.repaint();
		} else if (reason === "show") {
			this.fitSize();
			this.repaint();
		}
	}

	/* ---------- layout ---------- */

	private renderShell() {
		this.el.empty();
		this.el.addClass("tf-graph-pane");
		this.el.createDiv({ cls: "tf-toolbar tf-graph-toolbar" });
		const stage = this.el.createDiv({ cls: "tf-graph-stage" });
		this.canvasEl = stage.createDiv({ cls: "tf-graph-canvas" });
		this.legendEl = stage.createDiv({ cls: "tf-legend" });
		this.cardEl = stage.createDiv({ cls: "tf-hovercard" });
		this.renderToolbar();
		this.initGraph();
		this.built = true;
	}

	private renderToolbar() {
		const bar = this.el.querySelector(".tf-graph-toolbar") as HTMLElement;
		bar.empty();
		const state = this.ctx.data();
		const hasCites = !!state.citations;
		const modes = [
			{ value: "sim", label: "Similarity" },
			{ value: "bipartite", label: "Feature network" },
			{ value: "cite", label: hasCites ? "Citations" : "Citations (no data)" },
		];
		select(labelled(bar, "Mode"), modes, this.mode, (v) => {
			this.mode = v as Mode;
			this.renderToolbar();
			this.rebuild();
		});
		if (this.mode === "bipartite") {
			const dims = FIELDS.filter((f) => f.matrix && f.id !== "year").map((f) => ({ value: f.id, label: fieldLabel(f.id) }));
			select(labelled(bar, "Dimension"), dims, this.dim, (v) => {
				this.dim = v;
				this.rebuild();
			});
		}
		if (this.mode === "sim") {
			slider(bar, "k", 1, 15, 1, this.k, (v) => {
				this.k = v;
				this.rebuild();
			});
			slider(bar, "Min. sim.", 0, 0.8, 0.05, this.minSim, (v) => {
				this.minSim = v;
				this.rebuild();
			}, (v) => v.toFixed(2));
			checkbox(bar, "Citations as layer", this.citeLayer, (v) => {
				this.citeLayer = v;
				this.rebuild();
			}).disabled = !hasCites;
		}
		select(
			labelled(bar, "Shape"),
			[
				{ value: "", label: "none" },
				...FIELDS.filter((f) => f.schema && f.matrix && (f.schema.type === "single" || f.schema.type === "multi")).map((f) => ({ value: f.id, label: fieldLabel(f.id) })),
			],
			this.shapeFieldId() ?? "",
			(v) => {
				this.shapeField = v;
				this.renderLegend();
				this.repaint();
			}
		);
		select(
			labelled(bar, "Layout"),
			[
				{ value: "free", label: "free (similarity only)" },
				{ value: "topic", label: "by topic" },
				...(this.ctx.data().corpus.papers.some((p) => p.axisFamily) ? [{ value: "axis", label: "by topic family" }] : []),
				{ value: "cluster", label: "by cluster" },
			],
			this.arrange,
			(v) => {
				this.arrange = v as "free" | "topic" | "axis" | "cluster";
				this.applyLayoutForces();
				this.graph?.d3ReheatSimulation();
			}
		);
		select(
			labelled(bar, "Edges"),
			[
				{ value: "all", label: "all" },
				{ value: "focus", label: "focus only" },
			],
			this.edgeMode,
			(v) => {
				this.edgeMode = v as "all" | "focus";
				this.repaint();
			}
		);
		select(
			labelled(bar, "Colour"),
			[
				{ value: "topic", label: "Topic" },
				{ value: "cluster", label: "Cluster (label propagation)" },
				{ value: "reading", label: "Reading status" },
				{ value: "ai", label: "AI style" },
			],
			this.colorBy,
			(v) => {
				this.colorBy = v as "topic" | "cluster" | "reading" | "ai";
				this.renderLegend();
				this.ctx.refreshDetail();
				this.repaint();
			}
		);
		const groups = Object.entries(state.config.groups).map(([id, g]) => ({ value: id, label: g.label ?? id }));
		select(labelled(bar, "Outline"), [{ value: "", label: "–" }, ...groups], this.highlight, (v) => {
			this.highlight = v;
			this.renderLegend();
			this.repaint();
		});
		select(
			labelled(bar, "Outside filter"),
			[
				{ value: "dim", label: "dim" },
				{ value: "remove", label: "remove" },
			],
			this.outside,
			(v) => {
				this.outside = v as "dim" | "remove";
				this.rebuild();
			}
		);
		select(
			labelled(bar, "Size"),
			[
				{ value: "uniform", label: "uniform" },
				{ value: "degree", label: "Degree" },
				{ value: "citations", label: hasCites ? "Citations in corpus" : "Citations (no data)" },
				{ value: "ai", label: "AI style score" },
			],
			this.size,
			(v) => {
				this.size = v as "uniform" | "citations" | "degree" | "ai";
				this.repaint();
			}
		);
		checkbox(bar, "Bridges", this.showBridges, (v) => {
			this.showBridges = v;
			this.repaint();
		});
		const bubbleOpts = [
			{ value: "", label: "–" },
			{ value: "cluster", label: "Cluster" },
			...FIELDS.filter((f) => f.matrix && f.id !== "year" && (f.id !== "tags" || this.ctx.plugin.settings.tagFacet)).map((f) => ({
				value: f.id,
				label: fieldLabel(f.id),
			})),
		];
		select(labelled(bar, "Bubbles"), bubbleOpts, this.bubbleField, (v) => {
			this.bubbleField = v;
			this.renderToolbar();
			this.updateBubbles();
		});
		if (this.bubbleField) {
			slider(bar, "Min. papers", 2, 20, 1, this.bubbleMin, (v) => {
				this.bubbleMin = v;
				this.updateBubbles();
			});
			slider(bar, "Max. bubbles", 1, 20, 1, this.bubbleMax, (v) => {
				this.bubbleMax = v;
				this.updateBubbles();
			});
			checkbox(bar, "Pull together", this.bubblePull, (v) => {
				this.bubblePull = v;
				this.applyBubbleForce();
			});
		}
		checkbox(bar, "Planned paper", this.showPlanned, (v) => {
			this.showPlanned = v;
			this.rebuild();
		});
		checkbox(bar, "Legend", this.legendOpen, (v) => {
			this.legendOpen = v;
			this.renderLegend();
		});
		button(bar, "Save image", () => void this.saveImage()).setAttr("aria-label", "Save the graph as PNG in the project's Export folder");
	}

	/** Current canvas as PNG (on the note background) in the export folder; the embed link goes to the clipboard. */
	private async saveImage() {
		const src = this.canvasEl.querySelector("canvas");
		const out = document.createElement("canvas");
		const g = out.getContext("2d");
		if (!src || !g) return;
		out.width = src.width;
		out.height = src.height;
		g.fillStyle = getComputedStyle(this.el).getPropertyValue("--background-primary").trim() || "#ffffff";
		g.fillRect(0, 0, out.width, out.height);
		g.drawImage(src, 0, 0);
		const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
		if (!blob) {
			new Notice("Image not saved: the canvas could not be read");
			return;
		}
		const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-");
		const name = `Graph ${this.mode} ${stamp}.png`;
		try {
			const path = await this.ctx.plugin.data.writeExportBinary(name, await blob.arrayBuffer());
			await copyToClipboard(`![[${name}]]`);
			new Notice(`Image saved: ${path} (embed link copied)`);
		} catch (e) {
			new Notice(`Image not saved: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	private initGraph() {
		const g = new ForceGraph<GNode, GLink>(this.canvasEl);
		this.graph = g;
		g.backgroundColor("rgba(0,0,0,0)")
			.nodeId("id")
			.nodeLabel(() => "")
			.nodeCanvasObject((n, c, s) => this.drawNode(n, c, s))
			.nodePointerAreaPaint((n, color, c) => {
				c.fillStyle = color;
				c.beginPath();
				c.arc(n.x ?? 0, n.y ?? 0, this.radius(n) + 2, 0, 2 * Math.PI);
				c.fill();
			})
			.linkCanvasObjectMode(() => "replace")
			.linkCanvasObject((l, c, s) => this.drawLink(l, c, s))
			.cooldownTicks(300)
			.d3VelocityDecay(0.3)
			.onNodeHover((n) => {
				this.hover = n;
				this.canvasEl.style.cursor = n || this.hoverLink ? "pointer" : "";
				this.repaint();
			})
			.linkHoverPrecision(5)
			.onLinkHover((l) => {
				this.hoverLink = l;
				this.repaint();
			})
			.onNodeClick((n, ev) => this.onClick(n, ev))
			.onBackgroundClick(() => this.ctx.store.select(null))
			.onRenderFramePre((c, s) => {
				this.drawBubbles(c, s);
				this.drawGroupLabels(c, s);
			});
		g.d3Force("charge")?.strength(-45);
		g.d3Force("collide", forceCollide<GNode>((n) => this.radius(n) + 2.5).strength(0.7));
		let lastHover: GNode | null = null;
		this.canvasEl.addEventListener("mousemove", (ev) => {
			const n = this.hover;
			if (n && n !== lastHover && n.paper && (ev.ctrlKey || ev.metaKey)) this.ctx.hoverNote(ev, this.canvasEl, n.paper);
			lastHover = n;
			this.updateCard(ev);
		});
		this.canvasEl.addEventListener("mouseleave", () => {
			this.hover = null;
			this.hoverLink = null;
			this.updateCard(null);
			this.repaint();
		});
		this.resize = new ResizeObserver(() => this.fitSize());
		this.resize.observe(this.canvasEl);
	}

	private fitSize() {
		if (!this.graph) return;
		const w = this.canvasEl.clientWidth;
		const h = this.canvasEl.clientHeight;
		if (w > 0 && h > 0) this.graph.width(w).height(h);
	}

	/** Trigger one redraw without reheating the simulation. */
	private repaint() {
		const g = this.graph;
		if (g) g.zoom(g.zoom());
	}

	private onClick(n: GNode, ev: MouseEvent) {
		const now = Date.now();
		const dbl = this.lastClick.id === n.id && now - this.lastClick.t < 350;
		this.lastClick = { id: n.id, t: now };
		if (n.kind === "paper" && n.paper) {
			if (ev.ctrlKey || ev.metaKey || dbl) this.ctx.openNote(n.paper, ev.ctrlKey || ev.metaKey);
			else this.ctx.store.select(n.paper.key);
		} else if (n.kind === "planned") {
			this.ctx.store.setReference(PLANNED_KEY);
			if (dbl) this.ctx.switchTab("neighbors");
		} else if (n.kind === "value" && n.field && n.value !== undefined) {
			const field = n.field;
			const value = n.value;
			const keys = this.ctx.filteredNoScope().filter((p) => p.values[field]?.includes(value)).map((p) => p.key);
			this.ctx.store.setScope({ label: `${fieldLabel(field)}: ${this.ctx.label(field, value)}`, keys });
		}
	}

	/* ---------- data ---------- */

	private updateFilterSet() {
		this.inFilter = new Set(this.ctx.filtered().map((p) => p.key));
	}

	private rebuild() {
		if (!this.graph) return;
		const state = this.ctx.data();
		this.updateFilterSet();
		const papers = this.outside === "remove" ? this.ctx.filtered() : state.corpus.papers;
		const present = new Set(papers.map((p) => p.key));
		const old = this.nodes;
		const nodes = new Map<string, GNode>();
		const keep = (n: GNode): GNode => {
			const o = old.get(n.id);
			if (o) {
				Object.assign(o, { ...n, x: o.x, y: o.y });
				return o;
			}
			return n;
		};
		for (const p of papers) nodes.set(p.key, keep({ id: p.key, kind: "paper", paper: p, label: p.shortName }));
		const planned = this.showPlanned && this.mode !== "cite";
		if (planned) nodes.set(PLANNED_KEY, keep({ id: PLANNED_KEY, kind: "planned", label: state.config.planned_paper.label }));

		const links: GLink[] = [];
		const sim = this.ctx.similarity();
		const allowed = (i: number) => (i === 0 ? planned : present.has(sim.matrix.items[i].key));
		this.bridges = new Map();
		this.clusterOf = new Map();

		if (this.mode === "sim") {
			const edges = knnEdges(sim.matrix, this.k, this.minSim, allowed);
			for (const e of edges) links.push({ source: e.source, target: e.target, kind: "sim", sim: e.sim });
			this.bridges = findBridges(sim.matrix, this.k, this.minSim, this.ctx.plugin.settings.bridgeThreshold, (i) => i !== 0 && allowed(i));
			const paperEdges = edges.filter((e) => e.source !== PLANNED_KEY && e.target !== PLANNED_KEY);
			this.clusterOf = labelPropagation(papers.map((p) => p.key), paperEdges);
		}
		if (this.mode === "bipartite") {
			const field = this.dim;
			const counts = new Map<string, number>();
			for (const p of papers) for (const v of p.values[field] ?? []) counts.set(v, (counts.get(v) ?? 0) + 1);
			const usable = (v: string) => v !== OTHER && isInformative(v);
			for (const v of orderedValues(papers, field, state.corpus.order[field])) {
				if (!usable(v) || !counts.get(v)) continue;
				const id = `value:${field}:${v}`;
				nodes.set(id, keep({ id, kind: "value", field, value: v, count: counts.get(v), label: this.ctx.label(field, v) }));
			}
			for (const p of papers) {
				for (const v of p.values[field] ?? []) {
					const id = `value:${field}:${v}`;
					if (nodes.has(id)) links.push({ source: p.key, target: id, kind: "member", sim: 1 });
				}
			}
			if (planned) {
				const prof = normalizeProfile(state.config.planned_paper);
				for (const v of prof[field] ?? []) {
					const id = `value:${field}:${v}`;
					if (nodes.has(id)) links.push({ source: PLANNED_KEY, target: id, kind: "member", sim: 1 });
				}
			}
		}
		if (state.citations && (this.mode === "cite" || (this.mode === "sim" && this.citeLayer))) {
			for (const e of state.citations.edges) {
				if (nodes.has(e.from) && nodes.has(e.to)) links.push({ source: e.from, target: e.to, kind: "cite", sim: 1 });
			}
		}
		this.degree = new Map();
		for (const l of links) {
			if (l.kind === "cite") continue;
			for (const id of [endId(l.source), endId(l.target)]) this.degree.set(id, (this.degree.get(id) ?? 0) + 1);
		}
		this.nodes = nodes;
		this.links = links;
		this.adj = new Map();
		for (const l of links) {
			const a = endId(l.source);
			const b = endId(l.target);
			if (!this.adj.has(a)) this.adj.set(a, new Map());
			if (!this.adj.has(b)) this.adj.set(b, new Map());
			(this.adj.get(a) as Map<string, GLink>).set(b, l);
			(this.adj.get(b) as Map<string, GLink>).set(a, l);
		}

		const linkForce = this.graph.d3Force("link");
		if (linkForce) {
			linkForce
				.distance((l: GLink) => (l.kind === "sim" ? 25 + 50 * (1 - l.sim) : l.kind === "member" ? 40 : 60))
				.strength((l: GLink) => (l.kind === "sim" ? 0.2 + l.sim : l.kind === "member" ? 0.15 : this.mode === "cite" ? 0.2 : 0));
		}
		this.applyLayoutForces();
		this.graph.graphData({ nodes: [...nodes.values()], links });
		this.ctx.clusters = this.mode === "sim" ? this.clusterInfo(papers) : null;
		this.updateBubbles(false);
		this.renderLegend();
		this.ctx.refreshDetail();
		if (this.mode === "cite" && !state.citations) {
			this.legendEl.addClass("is-open");
		}
	}

	private clusterInfo(papers: Paper[]) {
		const byKey = this.clusterOf;
		const members = new Map<number, Paper[]>();
		for (const p of papers) {
			const c = byKey.get(p.key);
			if (c === undefined) continue;
			const arr = members.get(c) ?? [];
			arr.push(p);
			members.set(c, arr);
		}
		const cache = new Map<number, ReturnType<typeof clusterProfile>>();
		return {
			byKey,
			size: (c: number) => members.get(c)?.length ?? 0,
			profile: (c: number) => {
				let p = cache.get(c);
				if (!p) {
					p = clusterProfile(members.get(c) ?? [], papers, clusterFields(), 8);
					cache.set(c, p);
				}
				return p;
			},
		};
	}

	/* ---------- drawing ---------- */

	private pal(): Palette {
		if (!this.palette) this.palette = readPalette(this.el);
		return this.palette;
	}

	private radius(n: GNode): number {
		if (n.kind === "planned") return 9;
		if (n.kind === "value") return 4 + 1.6 * Math.sqrt(n.count ?? 1);
		if (this.size === "citations") return 3 + 1.8 * Math.sqrt(this.ctx.data().citations?.inCorpusCitations[n.id] ?? 0);
		if (this.size === "degree") return 2.5 + 0.9 * Math.sqrt(this.degree.get(n.id) ?? 0) * 1.5;
		if (this.size === "ai") return n.paper?.ai ? 2.5 + 9 * n.paper.ai.score : 2.5;
		return 4;
	}

	private colorOf(n: GNode): string {
		const pal = this.pal();
		const p = n.paper;
		if (!p) return pal.planned;
		if (!p.included) return pal.excluded;
		if (this.colorBy === "reading") return pal.reading[readingState(p, readingConfig(this.ctx.plugin.settings))];
		if (this.colorBy === "ai") return aiColor(pal, p);
		if (this.colorBy === "cluster") {
			const c = this.clusterOf.get(p.key);
			return c === undefined ? pal.faint : pal.cluster[c % pal.cluster.length];
		}
		return p.topicIndex >= 0 ? pal.topic[p.topicIndex % pal.topic.length] : pal.faint;
	}

	/** The paper in focus: hovered node, else the selected paper. */
	private focusId(): string | null {
		if (this.hover) return this.hover.id;
		const sel = this.ctx.store.selected;
		return sel && this.nodes.has(sel) ? sel : null;
	}

	private inFocus(id: string): boolean {
		const f = this.focusId();
		if (!f) return true;
		if (this.hoverLink && !this.hover) return id === endId(this.hoverLink.source) || id === endId(this.hoverLink.target);
		return id === f || (this.adj.get(f)?.has(id) ?? false);
	}

	private visibleState(n: GNode): number {
		const base = n.kind !== "paper" ? 1 : this.inFilter.has(n.id) ? 1 : 0.13;
		const f = this.focusId() ?? (this.hoverLink ? "link" : null);
		if (f && !this.inFocus(n.id)) return Math.min(base, 0.1);
		return base;
	}

	/* ---------- layout forces ---------- */

	/** Field for node shapes: chosen, else a "research type"-like field with 2–5 values. */
	private shapeFieldId(): string | null {
		if (this.shapeField !== null) return this.shapeField || null;
		const f = FIELDS.find((x) => x.schema && x.matrix && /type|typ/i.test(x.id) && x.schema.values.length >= 2 && x.schema.values.length <= 5);
		return f?.id ?? null;
	}

	private shapeValues(field: string): string[] {
		const order = this.ctx.data().corpus.order[field] ?? [];
		return order.filter((v) => isInformative(v) && v !== OTHER).slice(0, SHAPES.length);
	}

	private shapeFor(p: Paper | null | undefined): Shape {
		const f = this.shapeFieldId();
		if (!f || !p) return "circle";
		return shapeOf(p.values[f] ?? [], this.shapeValues(f));
	}

	/** Colour of a topic given by its code or full name. */
	private topicColor(codeOrTopic: string, pal: Palette): string | null {
		const topics = this.ctx.data().corpus.order.topic ?? [];
		const i = topics.findIndex((t) => t === codeOrTopic || topicCode(t) === codeOrTopic);
		return i >= 0 ? pal.topic[i % pal.topic.length] : null;
	}

	private groupOf(n: GNode): string | null {
		if (n.kind === "planned") {
			const t = this.ctx.data().config.planned_paper.topic;
			const code = t ? topicCode(t) : "";
			return this.arrange === "topic" ? code || null : this.arrange === "axis" ? (/^[A-Z]\d+$/.test(code) ? code[0] : null) : null;
		}
		const p = n.paper;
		if (!p) return null;
		if (this.arrange === "topic") return p.topicCode || null;
		if (this.arrange === "axis") return p.axisFamily || null;
		if (this.arrange === "cluster") {
			const c = this.clusterOf.get(p.key);
			return c === undefined ? null : `C${c + 1}`;
		}
		return null;
	}

	/** Pull papers towards a centre per group (on a circle); free layout removes the pull. */
	private applyLayoutForces() {
		const g = this.graph;
		if (!g) return;
		this.groupCentres = new Map();
		if (this.arrange === "free" || this.mode === "bipartite") {
			g.d3Force("gx", null);
			g.d3Force("gy", null);
			return;
		}
		const counts = new Map<string, number>();
		for (const n of this.nodes.values()) {
			const k = this.groupOf(n);
			if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
		}
		const keys = [...counts.keys()].sort();
		const total = [...counts.values()].reduce((a, b) => a + b, 0);
		const radius = 30 + 9 * Math.sqrt(total) * Math.sqrt(keys.length);
		keys.forEach((k, i) => {
			const a = (2 * Math.PI * i) / keys.length - Math.PI / 2;
			this.groupCentres.set(k, { x: radius * Math.cos(a), y: radius * Math.sin(a) });
		});
		const centre = (n: GNode) => this.groupCentres.get(this.groupOf(n) ?? "");
		const strength = (n: GNode) => (centre(n) ? 0.09 : 0.02);
		g.d3Force("gx", forceX<GNode>((n) => centre(n)?.x ?? 0).strength(strength));
		g.d3Force("gy", forceY<GNode>((n) => centre(n)?.y ?? 0).strength(strength));
	}

	/** Group names at the centroid of their members (when no bubbles of the same grouping are shown). */
	private drawGroupLabels(c: CanvasRenderingContext2D, scale: number) {
		if (this.groupCentres.size === 0) return;
		if (this.bubbleField && ["topic", "cluster"].includes(this.bubbleField) && this.bubbleField === this.arrange) return;
		const pal = this.pal();
		const acc = new Map<string, { x: number; y: number; n: number; minY: number }>();
		for (const n of this.nodes.values()) {
			const k = this.groupOf(n);
			if (!k || n.x === undefined || n.y === undefined || !this.inFilter.has(n.id)) continue;
			const a = acc.get(k) ?? { x: 0, y: 0, n: 0, minY: Infinity };
			a.x += n.x;
			a.y += n.y;
			a.n++;
			a.minY = Math.min(a.minY, n.y);
			acc.set(k, a);
		}
		const state = this.ctx.data();
		const name = (k: string) => {
			if (this.arrange === "topic") return state.corpus.order.topic?.find((t) => t.startsWith(k + " ")) ?? k;
			if (this.arrange === "axis") return k;
			const info = this.ctx.clusters;
			const c = Number(k.slice(1)) - 1;
			const top = info?.profile(c).slice(0, 2).map((f) => this.ctx.label(f.field, f.value)).join(", ");
			return `${k}${top ? ": " + top : ""}`;
		};
		c.save();
		c.textAlign = "center";
		c.textBaseline = "bottom";
		const fs = Math.max(12 / scale, 4);
		c.font = `700 ${fs}px ${pal.font}`;
		for (const [k, a] of acc) {
			const color = this.arrange === "topic" ? this.topicColor(k, pal) ?? pal.text : this.arrange === "cluster" ? pal.cluster[(Number(k.slice(1)) - 1) % pal.cluster.length] : pal.text;
			const text = `${name(k)} (${a.n})`;
			c.globalAlpha = this.focusId() ? 0.25 : 0.9;
			c.lineWidth = 3 / scale;
			c.strokeStyle = pal.background;
			c.strokeText(text, a.x / a.n, a.minY - 10);
			c.fillStyle = color;
			c.fillText(text, a.x / a.n, a.minY - 10);
		}
		c.restore();
	}

	/* ---------- hover card ---------- */

	private shared(a: string, b: string): string {
		const sim = this.ctx.similarity();
		const i = sim.matrix.index.get(a);
		const j = sim.matrix.index.get(b);
		if (i === undefined || j === undefined) return "";
		return sharedValues(sim.matrix.items[i], sim.matrix.items[j], sim.fields)
			.map((s) => `${FIELD_BY_ID.get(s.field)?.short ?? s.field} ${s.values.map((v) => this.ctx.label(s.field, v)).join(", ")}`)
			.join(" · ");
	}

	private nodeName(id: string): string {
		const n = this.nodes.get(id);
		return n?.label ?? id;
	}

	private updateCard(ev: MouseEvent | null) {
		const card = this.cardEl;
		const n = this.hover;
		const l = n ? null : this.hoverLink;
		if (!ev || (!n && !l)) {
			card.removeClass("is-visible");
			this.cardFor = "";
			return;
		}
		const id = n ? `n:${n.id}` : `l:${endId((l as GLink).source)}>${endId((l as GLink).target)}`;
		if (id !== this.cardFor) {
			this.cardFor = id;
			card.empty();
			if (n) this.fillNodeCard(card, n);
			else this.fillLinkCard(card, l as GLink);
		}
		card.addClass("is-visible");
		const stage = this.canvasEl.getBoundingClientRect();
		let x = ev.clientX - stage.left + 16;
		let y = ev.clientY - stage.top + 16;
		const w = card.offsetWidth || 320;
		const h = card.offsetHeight || 200;
		if (x + w > stage.width) x = Math.max(4, ev.clientX - stage.left - w - 16);
		if (y + h > stage.height) y = Math.max(4, stage.height - h - 4);
		card.style.left = `${x}px`;
		card.style.top = `${y}px`;
	}

	private fillNodeCard(card: HTMLElement, n: GNode) {
		const state = this.ctx.data();
		if (n.kind === "value" && n.field && n.value !== undefined) {
			card.createDiv({ cls: "tf-hc-title", text: `${fieldLabel(n.field)}: ${n.label}` });
			card.createDiv({ cls: "tf-muted", text: `${n.count} papers · click: use as selection` });
			const field = n.field;
			const value = n.value;
			const ps = state.corpus.papers.filter((p) => p.values[field]?.includes(value)).slice(0, 8);
			const ul = card.createEl("ul");
			for (const p of ps) ul.createEl("li", { text: `${p.shortName} (${p.topicCode})` });
			return;
		}
		const p = n.paper;
		card.createDiv({ cls: "tf-hc-title", text: p ? p.shortName : n.label });
		if (p) {
			card.createDiv({ cls: "tf-muted tf-small", text: `${p.key} · ${p.year ?? "n.d."} · ${p.topic}` });
			if (p.keyFinding) card.createDiv({ cls: "tf-hc-finding", text: p.keyFinding.length > 220 ? p.keyFinding.slice(0, 218) + " …" : p.keyFinding });
			const b = this.bridges.get(p.key);
			if (b !== undefined && this.mode === "sim") card.createDiv({ cls: "tf-small", text: `◆ Bridge: ${Math.round(b * 100)} % of neighbours from other topics` });
		}
		const nb = [...(this.adj.get(n.id)?.entries() ?? [])]
			.filter(([, l]) => l.kind !== "member")
			.sort((a, b) => b[1].sim - a[1].sim)
			.slice(0, 6);
		if (nb.length) {
			card.createDiv({ cls: "tf-hc-sub", text: this.mode === "cite" ? "Citations" : "Connected to" });
			const ul = card.createEl("ul");
			for (const [other, l] of nb) {
				const li = ul.createEl("li");
				if (l.kind === "cite") {
					li.createSpan({ text: `${endId(l.source) === n.id ? "cites" : "cited by"} ${this.nodeName(other)}` });
					continue;
				}
				li.createSpan({ cls: "tf-hc-name", text: `${this.nodeName(other)} ` });
				li.createSpan({ cls: "tf-muted", text: l.sim.toFixed(2) });
				const sh = this.shared(n.id, other);
				if (sh) li.createDiv({ cls: "tf-hc-shared", text: sh });
			}
		}
		card.createDiv({ cls: "tf-muted tf-small", text: "Click: focus + detail · double-click: note · Ctrl-hover: preview" });
	}

	private fillLinkCard(card: HTMLElement, l: GLink) {
		const a = endId(l.source);
		const b = endId(l.target);
		if (l.kind === "cite") {
			card.createDiv({ cls: "tf-hc-title", text: `${this.nodeName(a)} cites ${this.nodeName(b)}` });
			return;
		}
		if (l.kind === "member") {
			card.createDiv({ cls: "tf-hc-title", text: `${this.nodeName(a)} → ${this.nodeName(b)}` });
			return;
		}
		card.createDiv({ cls: "tf-hc-title", text: `${this.nodeName(a)} ↔ ${this.nodeName(b)}` });
		card.createDiv({ cls: "tf-muted", text: `Similarity ${l.sim.toFixed(2)}` });
		const sh = this.shared(a, b);
		card.createDiv({ cls: "tf-hc-sub", text: "Shared" });
		card.createDiv({ cls: "tf-hc-shared", text: sh || "–" });
	}

	private drawNode(n: GNode, c: CanvasRenderingContext2D, scale: number) {
		const pal = this.pal();
		const x = n.x ?? 0;
		const y = n.y ?? 0;
		const r = this.radius(n);
		const selected = this.ctx.store.selected === n.id;
		const hovered = this.hover === n;
		c.globalAlpha = this.visibleState(n);
		if (n.kind === "value") {
			c.fillStyle = pal.valueFill;
			c.strokeStyle = pal.text;
			c.lineWidth = 1 / scale;
			c.beginPath();
			c.arc(x, y, r, 0, 2 * Math.PI);
			c.fill();
			c.stroke();
		} else if (n.kind === "planned") {
			c.fillStyle = pal.planned;
			drawShape(c, "star", x, y, r);
			c.strokeStyle = pal.text;
			c.lineWidth = 1.5 / scale;
			c.stroke();
		} else {
			c.fillStyle = this.colorOf(n);
			drawShape(c, this.shapeFor(n.paper), x, y, r);
			if (this.highlight && n.paper?.values.group.includes(this.highlight)) {
				c.strokeStyle = pal.outline;
				c.lineWidth = 2.2 / scale;
				drawShape(c, this.shapeFor(n.paper), x, y, r + 2.2 / scale, true);
			}
			if (this.showBridges && this.mode === "sim" && this.bridges.has(n.id)) {
				c.fillStyle = pal.bridge;
				drawShape(c, "diamond", x + r * 0.9, y - r * 0.9, Math.max(1.6, r * 0.45));
			}
		}
		if (selected || hovered) {
			c.strokeStyle = pal.text;
			c.lineWidth = 1.5 / scale;
			c.beginPath();
			c.arc(x, y, r + 3 / scale + 1, 0, 2 * Math.PI);
			c.stroke();
		}
		const labelAlways = n.kind !== "paper" || selected || hovered || (this.focusId() !== null && this.inFocus(n.id));
		if (labelAlways || scale >= this.ctx.plugin.settings.labelZoom) {
			const fs = Math.max(10 / scale, n.kind === "paper" ? 2.5 : 3.5);
			c.font = `${n.kind === "paper" ? "" : "600 "}${fs}px ${pal.font}`;
			c.textAlign = "center";
			c.textBaseline = "top";
			c.fillStyle = pal.text;
			const text = n.kind === "paper" ? `${n.label} · ${n.id}` : n.kind === "value" ? `${n.label} (${n.count})` : n.label;
			c.fillText(text, x, y + r + 1.5);
		}
		c.globalAlpha = 1;
	}

	/** Recompute bubble membership (papers in the filter only). */
	private updateBubbles(render = true) {
		const field = this.bubbleField;
		if (!field || (field === "cluster" && this.clusterOf.size === 0)) {
			this.bubbles = [];
		} else {
			const papers = this.ctx.filtered().filter((p) => this.nodes.has(p.key));
			this.bubbles = bubbleGroups(papers, field, this.bubbleMin, this.bubbleMax, this.clusterOf);
		}
		this.applyBubbleForce();
		if (render) {
			this.renderLegend();
			this.repaint();
		}
	}

	private bubbleLabel(b: Bubble): string {
		if (this.bubbleField === "cluster") {
			const c = Number(b.value);
			const top = this.ctx.clusters?.profile(c).slice(0, 2).map((f) => this.ctx.label(f.field, f.value)).join(", ");
			return `C${c + 1}${top ? ": " + top : ""}`;
		}
		const label = this.ctx.label(this.bubbleField, b.value);
		return label.length > 48 ? label.slice(0, 46) + " …" : label;
	}

	private bubbleColor(b: Bubble, i: number): string {
		const pal = this.pal();
		if (this.bubbleField === "topic") return this.topicColor(b.value, pal) ?? pal.faint;
		if (this.bubbleField === "cluster") return pal.cluster[Number(b.value) % pal.cluster.length];
		return pal.cluster[i % pal.cluster.length];
	}

	/**
	 * Bubble per group: the hull of its core members with round corners, a
	 * soft fill and the name on a pill at the top. Members far outside get a
	 * thin line to the bubble.
	 */
	private drawBubbles(c: CanvasRenderingContext2D, scale: number) {
		if (this.bubbles.length === 0) return;
		const pal = this.pal();
		const pad = 16;
		this.bubbles.forEach((b, i) => {
			const nodes = b.keys.map((k) => this.nodes.get(k)).filter((n): n is GNode => !!n && n.x !== undefined && n.y !== undefined);
			const shape = bubbleShape(
				nodes.map((n) => ({ x: n.x as number, y: n.y as number })),
				pad
			);
			if (!shape) return;
			const color = this.bubbleColor(b, i);
			const outline = (grow: number) => {
				c.beginPath();
				shape.hull.forEach((p, j) => {
					const k = shape.corners[j];
					c.arc(p.x, p.y, pad + grow, k.from, k.to, shape.anticlockwise);
				});
				c.closePath();
			};
			c.save();
			// outliers: thin dotted line from the nearest corner to the paper
			c.globalAlpha = 0.35;
			c.strokeStyle = color;
			c.lineWidth = 1 / scale;
			c.setLineDash([2 / scale, 3 / scale]);
			for (const k of shape.outliers) {
				const n = nodes[k];
				const nx = n.x as number;
				const ny = n.y as number;
				const v = shape.hull.reduce((a, p) => (Math.hypot(p.x - nx, p.y - ny) < Math.hypot(a.x - nx, a.y - ny) ? p : a), shape.hull[0]);
				const ang = Math.atan2(ny - v.y, nx - v.x);
				c.beginPath();
				c.moveTo(v.x + pad * Math.cos(ang), v.y + pad * Math.sin(ang));
				c.lineTo(nx, ny);
				c.stroke();
			}
			c.setLineDash([]);
			// soft fill: a light halo and a denser body
			c.fillStyle = color;
			outline(pad * 0.35);
			c.globalAlpha = 0.05;
			c.fill();
			outline(0);
			c.globalAlpha = 0.09;
			c.fill();
			c.globalAlpha = 0.6;
			c.lineWidth = 1.5 / scale;
			c.stroke();
			// name on a pill at the top
			const fs = Math.max(11 / scale, 3.5);
			c.font = `600 ${fs}px ${pal.font}`;
			c.textAlign = "center";
			c.textBaseline = "middle";
			const text = `${this.bubbleLabel(b)} · ${b.keys.length}`;
			const w = (c.measureText(text)?.width ?? text.length * fs * 0.6) + fs;
			const { x, y: ty } = shape.top;
			const h = fs * 0.8;
			c.globalAlpha = 0.92;
			c.fillStyle = pal.background;
			c.beginPath();
			c.arc(x - w / 2 + h, ty, h, Math.PI / 2, (3 * Math.PI) / 2);
			c.arc(x + w / 2 - h, ty, h, (3 * Math.PI) / 2, Math.PI / 2);
			c.closePath();
			c.fill();
			c.globalAlpha = 0.8;
			c.lineWidth = 1 / scale;
			c.stroke();
			c.globalAlpha = 1;
			c.fillStyle = color;
			c.fillText(text, x, ty);
			c.restore();
		});
	}

	/**
	 * Pull members towards the centre of their bubble(s), so groups form
	 * compact islands. Centres follow the members, so the layout stays free.
	 */
	private applyBubbleForce() {
		const g = this.graph;
		if (!g) return;
		if (!this.bubblePull || this.bubbles.length === 0) {
			g.d3Force("bubble", null);
			return;
		}
		const groups = this.bubbles.map((b) => b.keys);
		const memberOf = new Map<string, number[]>();
		groups.forEach((keys, gi) => keys.forEach((k) => memberOf.set(k, [...(memberOf.get(k) ?? []), gi])));
		let nodes: (GNode & { vx?: number; vy?: number })[] = [];
		const force = (alpha: number) => {
			const sum = groups.map(() => ({ x: 0, y: 0, n: 0 }));
			for (const n of nodes) {
				for (const gi of memberOf.get(n.id) ?? []) {
					if (n.x === undefined || n.y === undefined) continue;
					sum[gi].x += n.x;
					sum[gi].y += n.y;
					sum[gi].n++;
				}
			}
			const k = 0.12 * alpha;
			for (const n of nodes) {
				const gs = (memberOf.get(n.id) ?? []).filter((gi) => sum[gi].n > 0);
				if (!gs.length || n.x === undefined || n.y === undefined) continue;
				const tx = gs.reduce((a, gi) => a + sum[gi].x / sum[gi].n, 0) / gs.length;
				const ty = gs.reduce((a, gi) => a + sum[gi].y / sum[gi].n, 0) / gs.length;
				n.vx = (n.vx ?? 0) + (tx - n.x) * k;
				n.vy = (n.vy ?? 0) + (ty - n.y) * k;
			}
		};
		force.initialize = (ns: GNode[]) => {
			nodes = ns;
		};
		g.d3Force("bubble", force as never);
		g.d3ReheatSimulation();
	}

	private drawLink(l: GLink, c: CanvasRenderingContext2D, scale: number) {
		const s = l.source as GNode;
		const t = l.target as GNode;
		if (s.x === undefined || t.x === undefined || s.y === undefined || t.y === undefined) return;
		const pal = this.pal();
		const vis = Math.min(this.visibleState(s), this.visibleState(t));
		const focus = this.focusId();
		const incident = !!focus && (s.id === focus || t.id === focus);
		const hovered = this.hoverLink === l;
		if (this.edgeMode === "focus" && !incident && !hovered && l.kind !== "member") return;
		if ((focus || this.hoverLink) && !incident && !hovered) {
			c.save();
			c.globalAlpha = 0.04;
			c.strokeStyle = pal.edge;
			c.lineWidth = 0.5 / scale;
			c.beginPath();
			c.moveTo(s.x, s.y);
			c.lineTo(t.x, t.y);
			c.stroke();
			c.restore();
			return;
		}
		c.save();
		const citeStrong = l.kind === "cite" && (incident || hovered);
		if (l.kind === "cite") {
			// quiet by default: thin grey lines; colour only for the focused paper's citations
			const base = this.mode === "cite" ? 0.28 : 0.14;
			c.globalAlpha = citeStrong ? 0.9 : vis < 1 ? 0.05 : base;
			c.strokeStyle = citeStrong ? pal.cite : pal.edge;
			c.lineWidth = (citeStrong ? 1.4 : 0.6) / Math.sqrt(scale);
		} else if (l.kind === "member") {
			c.globalAlpha = vis < 1 ? 0.06 : 0.35;
			c.strokeStyle = pal.edge;
			c.lineWidth = 0.6 / scale;
		} else {
			const strong = incident || hovered;
			c.globalAlpha = strong ? 0.9 : (vis < 1 ? 0.08 : 0.2) + (vis < 1 ? 0 : 0.6 * l.sim);
			c.strokeStyle = s.kind === "planned" || t.kind === "planned" ? pal.planned : strong ? pal.outline : pal.edge;
			c.lineWidth = ((strong ? 0.8 : 0.3) + 2.2 * l.sim * l.sim) / Math.sqrt(scale);
		}
		c.beginPath();
		c.moveTo(s.x, s.y);
		c.lineTo(t.x, t.y);
		c.stroke();
		if (l.kind === "cite") {
			const dx = t.x - s.x;
			const dy = t.y - s.y;
			const len = Math.hypot(dx, dy) || 1;
			const r = this.radius(t) + 1;
			const ax = t.x - (dx / len) * r;
			const ay = t.y - (dy / len) * r;
			const a = (citeStrong ? 4 : 2.5) / Math.sqrt(scale) + 0.5;
			c.fillStyle = citeStrong ? pal.cite : pal.edge;
			c.beginPath();
			c.moveTo(ax, ay);
			c.lineTo(ax - (dx / len) * a - (dy / len) * a * 0.5, ay - (dy / len) * a + (dx / len) * a * 0.5);
			c.lineTo(ax - (dx / len) * a + (dy / len) * a * 0.5, ay - (dy / len) * a - (dx / len) * a * 0.5);
			c.closePath();
			c.fill();
		}
		c.restore();
	}

	/* ---------- legend ---------- */

	private renderLegend() {
		const el = this.legendEl;
		el.empty();
		el.toggleClass("is-open", this.legendOpen);
		if (!this.legendOpen) return;
		const state = this.ctx.data();
		const pal = this.pal();
		const sw = (parent: HTMLElement, text: string, cls: string, topic?: string) => {
			const row = parent.createDiv({ cls: "tf-legend-row" });
			const s = row.createSpan({ cls: `tf-swatch ${cls}` });
			if (topic) setTopicIdx(s, state.corpus.order.topic ?? [], topic);
			row.createSpan({ text });
			return s;
		};
		if (this.mode === "cite" && !state.citations) {
			const box = el.createDiv({ cls: "tf-legend-note" });
			box.createEl("strong", { text: "No citation data." });
			box.createDiv({
				text: "Fetch them in the Citations tab.",
			});
		}
		if (this.colorBy === "topic") {
			const sec = el.createDiv({ cls: "tf-legend-sec" });
			sec.createDiv({ cls: "tf-legend-title", text: "Colour = topic" });
			for (const t of state.corpus.order.topic ?? []) sw(sec, t, "tf-topic-swatch", t);
		} else if (this.colorBy === "reading") {
			const sec = el.createDiv({ cls: "tf-legend-sec" });
			sec.createDiv({ cls: "tf-legend-title", text: "Colour = reading status" });
			const cfg = readingConfig(this.ctx.plugin.settings);
			const papers = state.corpus.papers;
			for (const s of ["done", "active", "open", "skip"] as const) {
				const n = papers.filter((p) => readingState(p, cfg) === s).length;
				sw(sec, `${STATE_LABELS[s]} (${n})`, `tf-progress-seg is-${s}`);
			}
		} else if (this.colorBy === "ai") {
			const sec = el.createDiv({ cls: "tf-legend-sec" });
			sec.createDiv({ cls: "tf-legend-title", text: "Colour = AI style" });
			const papers = state.corpus.papers;
			for (const l of ["high", "medium", "low", "none"] as const) {
				const n = papers.filter((p) => (p.ai?.level ?? "none") === l).length;
				const s = sw(sec, `${valueLabel(state, "ai", l)} (${n})`, "tf-ai-swatch");
				s.dataset.level = l;
			}
		} else {
			const sec = el.createDiv({ cls: "tf-legend-sec" });
			sec.createDiv({ cls: "tf-legend-title", text: "Colour = cluster" });
			const info = this.ctx.clusters;
			if (info) {
				const ids = [...new Set(info.byKey.values())].sort((a, b) => a - b).slice(0, 12);
				for (const c of ids) {
					const top = info.profile(c).slice(0, 2).map((f) => this.ctx.label(f.field, f.value)).join(", ");
					const s = sw(sec, `C${c + 1} (${info.size(c)}) ${top}`, "tf-cluster-swatch");
					s.dataset.cluster = String(c % pal.cluster.length);
				}
			}
		}
		const shapes = el.createDiv({ cls: "tf-legend-sec" });
		const sf = this.shapeFieldId();
		if (sf) {
			shapes.createDiv({ cls: "tf-legend-title", text: `Shape = ${fieldLabel(sf)}` });
			this.shapeValues(sf).forEach((v, i) => sw(shapes, this.ctx.label(sf, v), `tf-shape tf-shape-${SHAPES[i]}`));
			sw(shapes, "other / not extracted", "tf-shape tf-shape-hexagon");
		}
		const other = el.createDiv({ cls: "tf-legend-sec" });
		if (this.highlight) sw(other, `Outline: ${state.config.groups[this.highlight]?.label ?? this.highlight}`, "tf-swatch-outline");
		if (this.mode === "sim") {
			sw(other, "Edge: similarity (strength = width)", "tf-swatch-edge");
			if (this.showBridges) sw(other, `Bridge (≥ ${Math.round(this.ctx.plugin.settings.bridgeThreshold * 100)} % other topics among neighbours, ${this.bridges.size})`, "tf-swatch-bridge");
		}
		if (this.links.some((l) => l.kind === "cite")) sw(other, "Edge: citation (arrow to the cited paper, coloured for the selected paper)", "tf-swatch-cite");
		if (this.mode === "bipartite") sw(other, `Feature nodes ${fieldLabel(this.dim)} (size = count)`, "tf-swatch-value");
		if (this.showPlanned && this.mode !== "cite") sw(other, state.config.planned_paper.label, "tf-swatch-planned");
		if (this.bubbleField) {
			const field = this.bubbleField === "cluster" ? "Cluster" : fieldLabel(this.bubbleField);
			other.createDiv({
				cls: "tf-muted tf-small",
				text: `Bubbles: ${field}, ${this.bubbles.length} groups with ≥ ${this.bubbleMin} papers in filter`,
			});
		}
		other.createDiv({ cls: "tf-muted tf-small", text: "Click: detail · double-click/Ctrl-click: open note" });
	}
}

function aiColor(pal: Palette, p: Paper): string {
	const l = p.ai?.level;
	return l === "high" || l === "medium" || l === "low" ? pal.ai[l] : pal.ai.none;
}
