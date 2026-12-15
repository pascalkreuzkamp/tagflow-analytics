import { ItemView, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type TagFlowPlugin from "../../main";
import type { FacetState } from "../types";
import { TabId, VIEW_TYPE_RESEARCH, checkbox } from "./common";
import { GapsTab } from "./GapsTab";
import { GraphTab } from "./GraphTab";
import { MatrixTab } from "./MatrixTab";
import { NeighborsTab } from "./NeighborsTab";
import { CitationsTab } from "./CitationsTab";
import { TimelineTab } from "./TimelineTab";
import { ReadingTab } from "./ReadingTab";
import { SchemaTab } from "./SchemaTab";
import type { Session } from "./Session";
import { isProjectNote } from "../data/project";
import { ViewsBar } from "./ViewsBar";

export { VIEW_TYPE_RESEARCH };

export type UpdateReason = "filter" | "data" | "selection" | "reference" | "show";

export interface Tab {
	mount(el: HTMLElement): void;
	update(reason: UpdateReason): void;
	destroy(): void;
	/** Settings of the tab for a saved view (plain values only). */
	getViewState?(): Record<string, unknown>;
	/** Restore settings of a saved view; unknown or mistyped keys are ignored. */
	setViewState?(state: Record<string, unknown>): void;
}

const TABS: { id: TabId; label: string }[] = [
	{ id: "gaps", label: "Gaps" },
	{ id: "matrix", label: "Matrix" },
	{ id: "graph", label: "Graph" },
	{ id: "neighbors", label: "Neighbors" },
	{ id: "citations", label: "Citations" },
	{ id: "reading", label: "Reading" },
	{ id: "time", label: "Timeline" },
	{ id: "schema", label: "Schema" },
];

/** Centre view: project bar and the analysis tabs. Filter and paper live in the sidebars. */
export class ResearchView extends ItemView {
	private activeTab: TabId = "gaps";
	private tabs = new Map<TabId, { tab: Tab; el: HTMLElement }>();
	private tabBar!: HTMLElement;
	private tabBody!: HTMLElement;
	private banner!: HTMLElement;
	private built = false;
	/** Tabs whose data changed while hidden; refreshed when shown. */
	private stale = new Set<TabId>();
	private viewsEl: HTMLElement | null = null;
	readonly views: ViewsBar;


	constructor(leaf: WorkspaceLeaf, readonly plugin: TagFlowPlugin) {
		super(leaf);
		this.views = new ViewsBar({
			app: this.app,
			plugin: this.plugin,
			session: this.plugin.session,
			activeTab: () => this.activeTab,
			tabState: () => this.tabs.get(this.activeTab)?.tab.getViewState?.(),
			openTab: (id, state) => {
				const t = this.ensureTab(id);
				if (state) t.tab.setViewState?.(state);
				this.switchTab(id);
			},
			isTab: (id): id is TabId => TABS.some((t) => t.id === id),
		});
	}

	get session(): Session {
		return this.plugin.session;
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
		root.createDiv({ cls: "tf-empty", text: "Loading data …" });
		const s = this.session;
		s.research = this;
		this.register(() => {
			if (s.research === this) s.research = null;
		});
		this.register(s.on("data", () => this.onData()));
		this.register(s.on("failure", () => this.onFailure()));
		for (const r of ["filter", "selection", "reference"] as const) this.register(s.on(r, () => this.tabs.get(this.activeTab)?.tab.update(r)));
		const st = await this.plugin.data.ensureLoaded();
		if (st && !this.built) this.onData();
	}

	async onClose() {
		this.destroyTabs();
	}

	private destroyTabs() {
		for (const { tab } of this.tabs.values()) tab.destroy();
		this.tabs.clear();
	}

	private onFailure() {
		this.built = false;
		this.destroyTabs();
		const root = this.contentEl;
		root.empty();
		const box = root.createDiv({ cls: "tf-empty" });
		box.createEl("h4", { text: "TagFlow Research: data not available" });
		for (const p of this.session.problems) box.createDiv({ text: p });
		box.createDiv({ cls: "tf-muted", text: "Check the paths in Settings → TagFlow Research." });
	}

	switchTab(id: TabId): void {
		this.activeTab = id;
		this.tabBar?.querySelectorAll(".tf-tab").forEach((el) => el.toggleClass("is-active", (el as HTMLElement).dataset.tab === id));
		for (const [tid, t] of this.tabs) t.el.toggle(tid === id);
		if (this.built) this.ensureTab(id).tab.update("show");
		this.app.workspace.requestSaveLayout();
	}

	openMatrixPreset(presetId: string, filter?: Record<string, FacetState>): void {
		const store = this.session.store;
		const m = this.ensureTab("matrix").tab as MatrixTab;
		if (filter && Object.keys(filter).length) {
			store.setFilter({ ...store.filter, facets: { ...store.filter.facets, ...filter } }, store.scope);
		}
		m.applyPreset(presetId);
		this.switchTab("matrix");
	}

	private onData() {
		if (!this.built) this.build();
		this.renderBanner();
		if (this.viewsEl) this.views.render(this.viewsEl);
		for (const [id, t] of this.tabs) {
			if (id === this.activeTab) t.tab.update("data");
			else this.stale.add(id);
		}
	}

	private build() {
		const root = this.contentEl;
		root.empty();
		const main = root.createDiv({ cls: "tf-col tf-main" });
		this.banner = main.createDiv({ cls: "tf-banner" });
		this.tabBar = main.createDiv({ cls: "tf-tabs" });
		for (const t of TABS) {
			const b = this.tabBar.createEl("button", { cls: "tf-tab", text: t.label });
			b.dataset.tab = t.id;
			b.addEventListener("click", () => this.switchTab(t.id));
		}
		this.viewsEl = this.tabBar.createDiv({ cls: "tf-views" });
		this.tabBody = main.createDiv({ cls: "tf-tab-body" });
		this.built = true;
		this.switchTab(this.activeTab);
	}

	private ensureTab(id: TabId): { tab: Tab; el: HTMLElement } {
		let t = this.tabs.get(id);
		if (!t) {
			const el = this.tabBody.createDiv({ cls: `tf-tab-pane tf-pane-${id}` });
			const ctx = this.session;
			const tab: Tab =
				id === "gaps" ? new GapsTab(ctx) :
				id === "matrix" ? new MatrixTab(ctx) :
				id === "graph" ? new GraphTab(ctx) :
				id === "neighbors" ? new NeighborsTab(ctx) :
				id === "citations" ? new CitationsTab(ctx) :
				id === "reading" ? new ReadingTab(ctx) :
				id === "schema" ? new SchemaTab(ctx) :
				new TimelineTab(ctx);
			tab.mount(el);
			t = { tab, el };
			this.tabs.set(id, t);
			el.toggle(id === this.activeTab);
		}
		if (this.stale.delete(id)) t.tab.update("data");
		return t;
	}

	/** Project notes in the vault (frontmatter tagflow-project: true). */
	private projectNotes(): TFile[] {
		return this.app.vault.getMarkdownFiles().filter((f) => isProjectNote(this.app.metadataCache.getFileCache(f)?.frontmatter as Record<string, unknown> | undefined));
	}

	private renderBanner() {
		this.banner.empty();
		const s = this.session.state;
		if (!s) return;
		const c = s.corpus;
		const bar = this.banner.createDiv({ cls: "tf-project-bar" });
		const projects = this.projectNotes();
		const current = this.plugin.settings.projectPath;
		if (projects.length > 1) {
			const sel = bar.createEl("select", { cls: "dropdown" });
			for (const f of projects) sel.createEl("option", { value: f.path, text: f.basename }).selected = f.path === current;
			sel.addEventListener("change", () => {
				this.plugin.settings.projectPath = sel.value;
				void this.plugin.saveSettings();
			});
		} else {
			bar.createEl("strong", { text: s.project?.name ?? "no project note" });
		}
		if (s.project) {
			const link = bar.createEl("a", { cls: "tf-link", text: "Project note" });
			link.addEventListener("click", () => void this.app.workspace.openLinkText(this.plugin.settings.projectPath, "", false));
		}
		if (s.project) {
			const exp = bar.createEl("a", { cls: "tf-link", text: "Export" });
			exp.setAttr("aria-label", "Write an overview, a paper list and a timeline to the project's Export folder");
			exp.addEventListener("click", () => void this.plugin.exportProject());
		}
		checkbox(bar, s.project?.context?.length ? "Excluded and context papers" : "Excluded papers", this.plugin.settings.showExcluded, (v) => {
			this.plugin.settings.showExcluded = v;
			void this.plugin.saveSettings();
		});
		const info = bar.createDiv({ cls: "tf-banner-info" });
		const incl = c.papers.filter((p) => p.included).length;
		const ctxN = c.papers.filter((p) => p.context).length;
		const fromNotes = c.papers.filter((p) => s.notes.get(p.key)?.extraction?.record).length;
		info.setText(
			`${incl} included papers${c.papers.length - incl - ctxN ? ` + ${c.papers.length - incl - ctxN} excluded` : ""}${ctxN ? ` + ${ctxN} context` : ""} · ` +
				`${fromNotes} with extraction note · ${c.withoutNote.length} without ZotFlow note · ` +
				(s.citations ? `${s.citations.edges.length} citation edges` : "no citation data")
		);
		if (s.problems.length) {
			const d = this.banner.createEl("details", { cls: "tf-problems" });
			d.createEl("summary", { text: `${s.problems.length} notices` });
			for (const p of s.problems) d.createDiv({ text: p });
		}
	}
}
