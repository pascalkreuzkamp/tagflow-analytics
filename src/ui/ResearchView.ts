import { ItemView, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type TagFlowPlugin from "../../main";
import type { DataState } from "../DataService";
import { SimilarityMatrix, paperItem, profileItem, resolveWeights } from "../analysis/similarity";
import { PLANNED_KEY, Store, filterPapers } from "../data/store";
import type { FacetState, Paper } from "../types";
import { ClusterInfo, SimModel, TabId, VIEW_TYPE_RESEARCH, ViewContext, valueLabel } from "./common";
import { DetailPanel } from "./DetailPanel";
import { FilterPanel } from "./FilterPanel";
import { GapsTab } from "./GapsTab";
import { GraphTab } from "./GraphTab";
import { MatrixTab } from "./MatrixTab";
import { NeighborsTab } from "./NeighborsTab";
import { TimelineTab } from "./TimelineTab";
import { ReadingTab } from "./ReadingTab";

export { VIEW_TYPE_RESEARCH };

export type UpdateReason = "filter" | "data" | "selection" | "reference" | "show";

export interface Tab {
	mount(el: HTMLElement): void;
	update(reason: UpdateReason): void;
	destroy(): void;
}

const TABS: { id: TabId; label: string }[] = [
	{ id: "gaps", label: "Lücken" },
	{ id: "matrix", label: "Matrix" },
	{ id: "graph", label: "Zusammenhänge" },
	{ id: "neighbors", label: "Nachbarn" },
	{ id: "reading", label: "Lesen" },
	{ id: "time", label: "Zeit" },
];

export class ResearchView extends ItemView implements ViewContext {
	store = new Store();
	clusters: ClusterInfo | null = null;
	private state: DataState | null = null;
	private activeTab: TabId = "gaps";
	private tabs = new Map<TabId, { tab: Tab; el: HTMLElement }>();
	private filterPanel: FilterPanel | null = null;
	private detailPanel: DetailPanel | null = null;
	private tabBar!: HTMLElement;
	private tabBody!: HTMLElement;
	private banner!: HTMLElement;
	private cache: { filtered?: Paper[]; noScope?: Paper[]; sim?: SimModel } = {};
	private built = false;
	/** Tabs whose data changed while hidden; refreshed when shown. */
	private stale = new Set<TabId>();

	constructor(leaf: WorkspaceLeaf, readonly plugin: TagFlowPlugin) {
		super(leaf);
	}

	getViewType() {
		return VIEW_TYPE_RESEARCH;
	}

	getDisplayText() {
		return "TagFlow Research";
	}

	getIcon() {
		return "git-merge";
	}

	getState(): Record<string, unknown> {
		return { tab: this.activeTab };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const tab = (state as { tab?: TabId } | null)?.tab;
		if (tab && TABS.some((t) => t.id === tab)) {
			if (this.built) this.switchTab(tab);
			else this.activeTab = tab;
		}
		await super.setState(state, result);
	}

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass("tagflow-research");
		root.createDiv({ cls: "tf-empty", text: "Daten werden geladen …" });
		this.register(this.plugin.data.subscribe((s) => this.onData(s)));
		this.register(
			this.plugin.data.onFailure((problems) => {
				this.state = null;
				this.built = false;
				this.destroyTabs();
				root.empty();
				const box = root.createDiv({ cls: "tf-empty" });
				box.createEl("h4", { text: "TagFlow Research: Daten nicht verfügbar" });
				for (const p of problems) box.createDiv({ text: p });
				box.createDiv({ cls: "tf-muted", text: "Pfade unter Einstellungen → TagFlow Research prüfen." });
			})
		);
		const offs = [
			this.store.on("filter", () => this.onStore("filter")),
			this.store.on("selection", () => this.onStore("selection")),
			this.store.on("reference", () => this.onStore("reference")),
		];
		this.register(() => offs.forEach((f) => f()));
		const s = await this.plugin.data.ensureLoaded();
		if (s && !this.built) this.onData(s);
	}

	async onClose() {
		this.destroyTabs();
		this.filterPanel?.destroy();
		this.store.clearListeners();
	}

	private destroyTabs() {
		for (const { tab } of this.tabs.values()) tab.destroy();
		this.tabs.clear();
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

	openNote(p: Paper, newLeaf = false): void {
		if (!p.note) return;
		void this.app.workspace.openLinkText(p.note.path, "", newLeaf);
	}

	hoverNote(ev: MouseEvent, target: HTMLElement, p: Paper): void {
		if (!p.note) return;
		this.app.workspace.trigger("hover-link", {
			event: ev,
			source: VIEW_TYPE_RESEARCH,
			hoverParent: this,
			targetEl: target,
			linktext: p.note.path,
			sourcePath: "",
		});
	}

	switchTab(id: TabId): void {
		this.activeTab = id;
		this.tabBar?.querySelectorAll(".tf-tab").forEach((el) => el.toggleClass("is-active", (el as HTMLElement).dataset.tab === id));
		for (const [tid, t] of this.tabs) t.el.toggle(tid === id);
		this.ensureTab(id).tab.update("show");
		this.app.workspace.requestSaveLayout();
	}

	openMatrixPreset(presetId: string, filter?: Record<string, FacetState>): void {
		const m = this.ensureTab("matrix").tab as MatrixTab;
		if (filter && Object.keys(filter).length) {
			this.store.setFilter({ ...this.store.filter, facets: { ...this.store.filter.facets, ...filter } }, this.store.scope);
		}
		m.applyPreset(presetId);
		this.switchTab("matrix");
	}

	refreshDetail(): void {
		this.detailPanel?.update();
	}

	/* ---------- updates ---------- */

	private onData(s: DataState) {
		this.state = s;
		this.cache = {};
		// keys that disappeared on reload
		if (this.store.selected && !s.corpus.byKey.has(this.store.selected)) this.store.selected = null;
		if (this.store.reference !== PLANNED_KEY && !s.corpus.byKey.has(this.store.reference)) this.store.reference = PLANNED_KEY;
		if (!this.built) this.build();
		this.renderBanner();
		this.filterPanel?.update();
		this.detailPanel?.update();
		for (const [id, t] of this.tabs) {
			if (id === this.activeTab) t.tab.update("data");
			else this.stale.add(id);
		}
	}

	private onStore(reason: "filter" | "selection" | "reference") {
		if (!this.state) return;
		if (reason === "filter") {
			this.cache.filtered = undefined;
			this.cache.noScope = undefined;
			this.filterPanel?.update();
		}
		this.detailPanel?.update();
		this.tabs.get(this.activeTab)?.tab.update(reason);
	}

	private build() {
		const root = this.contentEl;
		root.empty();
		const left = root.createDiv({ cls: "tf-col tf-left" });
		const main = root.createDiv({ cls: "tf-col tf-main" });
		const right = root.createDiv({ cls: "tf-col tf-right" });
		this.banner = main.createDiv({ cls: "tf-banner" });
		this.tabBar = main.createDiv({ cls: "tf-tabs" });
		for (const t of TABS) {
			const b = this.tabBar.createEl("button", { cls: "tf-tab", text: t.label });
			b.dataset.tab = t.id;
			b.addEventListener("click", () => this.switchTab(t.id));
		}
		this.tabBody = main.createDiv({ cls: "tf-tab-body" });
		this.filterPanel = new FilterPanel(this, left);
		this.filterPanel.mount();
		this.detailPanel = new DetailPanel(this, right);
		this.built = true;
		this.switchTab(this.activeTab);
	}

	private ensureTab(id: TabId): { tab: Tab; el: HTMLElement } {
		let t = this.tabs.get(id);
		if (!t) {
			const el = this.tabBody.createDiv({ cls: `tf-tab-pane tf-pane-${id}` });
			const tab: Tab =
				id === "gaps" ? new GapsTab(this) :
				id === "matrix" ? new MatrixTab(this) :
				id === "graph" ? new GraphTab(this) :
				id === "neighbors" ? new NeighborsTab(this) :
				id === "reading" ? new ReadingTab(this) :
				new TimelineTab(this);
			tab.mount(el);
			t = { tab, el };
			this.tabs.set(id, t);
			el.toggle(id === this.activeTab);
		}
		if (this.stale.delete(id)) t.tab.update("data");
		return t;
	}

	private renderBanner() {
		this.banner.empty();
		const s = this.state;
		if (!s) return;
		const c = s.corpus;
		const info = this.banner.createDiv({ cls: "tf-banner-info" });
		const incl = c.papers.filter((p) => p.included).length;
		info.setText(
			`${incl} eingeschlossene Paper${c.papers.length > incl ? ` + ${c.papers.length - incl} ausgeschlossene` : ""} · ` +
				`${c.withoutNote.length} ohne Notiz · Schema ${c.version || "?"} · ` +
				(s.citations ? `${s.citations.edges.length} Zitatkanten` : "keine Zitatdaten")
		);
		if (s.problems.length) {
			const d = this.banner.createEl("details", { cls: "tf-problems" });
			d.createEl("summary", { text: `${s.problems.length} Hinweise` });
			for (const p of s.problems) d.createDiv({ text: p });
		}
	}
}
