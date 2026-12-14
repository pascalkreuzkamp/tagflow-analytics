import { ItemView, TFile, WorkspaceLeaf } from "obsidian";
import type TagFlowPlugin from "../../main";
import { DetailPanel } from "./DetailPanel";
import { FilterPanel } from "./FilterPanel";
import type { Session } from "./Session";

export const VIEW_TYPE_FILTER = "tagflow-filter-view";
export const VIEW_TYPE_PAPER = "tagflow-paper-view";

/** Shows a loading or failure message until data is there. */
function placeholder(root: HTMLElement, session: Session) {
	root.empty();
	const box = root.createDiv({ cls: "tf-empty" });
	if (session.problems.length && !session.state) {
		box.createEl("h4", { text: "TagFlow: Daten nicht verfügbar" });
		for (const p of session.problems) box.createDiv({ text: p });
	} else box.setText("Daten werden geladen …");
}

/** Left sidebar: facet filter of the active project. */
export class FilterView extends ItemView {
	private panel: FilterPanel | null = null;

	constructor(leaf: WorkspaceLeaf, private plugin: TagFlowPlugin) {
		super(leaf);
	}

	getViewType() {
		return VIEW_TYPE_FILTER;
	}
	getDisplayText() {
		return "TagFlow Filter";
	}
	getIcon() {
		return "filter";
	}

	async onOpen() {
		const session = this.plugin.session;
		const root = this.contentEl;
		root.addClass("tagflow-research", "tf-side");
		const render = () => {
			if (!session.state) return placeholder(root, session);
			if (!this.panel) {
				root.empty();
				this.panel = new FilterPanel(session, root.createDiv({ cls: "tf-col tf-left" }));
				this.panel.mount();
			}
			this.panel.update();
		};
		for (const ev of ["data", "filter", "failure"] as const) this.register(session.on(ev, render));
		render();
		void this.plugin.data.ensureLoaded();
	}

	async onClose() {
		this.panel?.destroy();
		this.panel = null;
	}
}

/** Right sidebar: paper list of the filter, or the selected paper. Follows the open ZotFlow note. */
export class PaperView extends ItemView {
	private panel: DetailPanel | null = null;

	constructor(leaf: WorkspaceLeaf, private plugin: TagFlowPlugin) {
		super(leaf);
	}

	getViewType() {
		return VIEW_TYPE_PAPER;
	}
	getDisplayText() {
		return "TagFlow Paper";
	}
	getIcon() {
		return "file-text";
	}

	async onOpen() {
		const session = this.plugin.session;
		const root = this.contentEl;
		root.addClass("tagflow-research", "tf-side");
		const render = () => {
			if (!session.state) return placeholder(root, session);
			if (!this.panel) {
				root.empty();
				this.panel = new DetailPanel(session, root.createDiv({ cls: "tf-col tf-right" }));
			}
			this.panel.update();
		};
		for (const ev of ["data", "filter", "selection", "reference", "clusters", "failure"] as const) this.register(session.on(ev, render));
		this.registerEvent(
			this.app.workspace.on("file-open", (f) => {
				if (!(f instanceof TFile) || !session.state) return;
				const key = this.app.metadataCache.getFileCache(f)?.frontmatter?.["zotero-key"];
				if (typeof key === "string" && session.state.corpus.byKey.has(key) && session.store.selected !== key) session.store.select(key);
			})
		);
		render();
		void this.plugin.data.ensureLoaded();
	}

	async onClose() {
		this.panel = null;
	}
}
