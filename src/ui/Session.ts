import type { App } from "obsidian";
import type TagFlowPlugin from "../../main";
import type { DataState } from "../DataService";
import { SimilarityMatrix, paperItem, profileItem, resolveWeights } from "../analysis/similarity";
import { PLANNED_KEY, Store, filterPapers } from "../data/store";
import type { FacetState, Paper } from "../types";
import { ClusterInfo, SimModel, TabId, ViewContext, valueLabel } from "./common";

export type SessionEvent = "data" | "filter" | "selection" | "reference" | "clusters" | "failure";

/**
 * State shared by the TagFlow views (filter sidebar, research view, paper
 * sidebar): data, filter/selection store and derived caches.
 */
export class Session implements ViewContext {
	readonly store = new Store();
	clusters: ClusterInfo | null = null;
	state: DataState | null = null;
	problems: string[] = [];
	private cache: { filtered?: Paper[]; noScope?: Paper[]; sim?: SimModel } = {};
	private listeners = new Map<SessionEvent, Set<() => void>>();
	/** Set by the research view while it is open. */
	research: { switchTab(id: TabId): void; openMatrixPreset(id: string, filter?: Record<string, FacetState>): void } | null = null;
	private hoverParent = { hoverPopover: null };

	constructor(readonly app: App, readonly plugin: TagFlowPlugin) {
		plugin.register(plugin.data.subscribe((s) => this.onData(s)));
		plugin.register(
			plugin.data.onFailure((problems) => {
				this.state = null;
				this.problems = problems;
				this.emit("failure");
			})
		);
		this.store.on("filter", () => {
			this.cache.filtered = undefined;
			this.cache.noScope = undefined;
			this.emit("filter");
		});
		this.store.on("selection", () => this.emit("selection"));
		this.store.on("reference", () => this.emit("reference"));
	}

	on(ev: SessionEvent, fn: () => void): () => void {
		const set = this.listeners.get(ev) ?? new Set();
		set.add(fn);
		this.listeners.set(ev, set);
		return () => set.delete(fn);
	}

	private emit(ev: SessionEvent) {
		for (const fn of [...(this.listeners.get(ev) ?? [])]) fn();
	}

	private onData(s: DataState) {
		this.state = s;
		this.problems = s.problems;
		this.cache = {};
		this.clusters = null;
		if (this.store.selected && !s.corpus.byKey.has(this.store.selected)) this.store.selected = null;
		if (this.store.reference !== PLANNED_KEY && !s.corpus.byKey.has(this.store.reference)) this.store.reference = PLANNED_KEY;
		this.emit("data");
	}

	/* ---------- ViewContext ---------- */

	data(): DataState {
		if (!this.state) throw new Error("TagFlow: no data");
		return this.state;
	}

	filtered(): Paper[] {
		if (!this.cache.filtered) this.cache.filtered = filterPapers(this.data().corpus.papers, this.store.filter, this.store.scope);
		return this.cache.filtered;
	}

	filteredNoScope(): Paper[] {
		if (!this.cache.noScope) this.cache.noScope = filterPapers(this.data().corpus.papers, this.store.filter, null);
		return this.cache.noScope;
	}

	similarity(): SimModel {
		if (!this.cache.sim) {
			const st = this.data();
			const fields = resolveWeights(st.config.similarity.weights);
			const items = [profileItem(PLANNED_KEY, st.config.planned_paper, fields), ...st.corpus.papers.map((p) => paperItem(p, fields))];
			this.cache.sim = { matrix: new SimilarityMatrix(items, fields), fields };
		}
		return this.cache.sim;
	}

	label(field: string, value: string): string {
		return valueLabel(this.state, field, value);
	}

	openNote(p: Paper, newLeaf = false, line?: number): void {
		if (!p.note) return;
		void this.app.workspace.openLinkText(p.note.path, "", newLeaf, line !== undefined ? { eState: { line } } : undefined);
	}

	hoverNote(ev: MouseEvent, target: HTMLElement, p: Paper): void {
		if (!p.note) return;
		this.app.workspace.trigger("hover-link", {
			event: ev,
			source: "tagflow-research-view",
			hoverParent: this.hoverParent,
			targetEl: target,
			linktext: p.note.path,
			sourcePath: "",
		});
	}

	switchTab(id: TabId): void {
		if (this.research) this.research.switchTab(id);
		else void this.plugin.activateView().then(() => this.research?.switchTab(id));
	}

	openMatrixPreset(presetId: string, filter?: Record<string, FacetState>): void {
		if (this.research) this.research.openMatrixPreset(presetId, filter);
		else void this.plugin.activateView().then(() => this.research?.openMatrixPreset(presetId, filter));
	}

	refreshDetail(): void {
		this.emit("clusters");
	}
}
