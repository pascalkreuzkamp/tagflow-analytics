import { App, Notice, setIcon } from "obsidian";
import type TagFlowPlugin from "../../main";
import { cloneFilter } from "../data/store";
import type { FilterPreset } from "../types";
import type { TabId } from "./common";
import { ConfirmModal, PromptModal } from "./PromptModal";
import type { Session } from "./Session";

/** What the bar needs from the research view. */
export interface ViewsHost {
	app: App;
	plugin: TagFlowPlugin;
	session: Session;
	activeTab(): TabId;
	/** Settings of the active tab, if it has any. */
	tabState(): Record<string, unknown> | undefined;
	/** Switch to the tab and restore its settings. */
	openTab(id: TabId, state: Record<string, unknown> | undefined): void;
	isTab(id: string): id is TabId;
}

export function viewId(name: string): string {
	return "view_" + (name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "_").replace(/^_|_$/g, "") || String(Date.now()));
}

/** Saved views of the project (presets with a tab), in the order of the project note. */
export function savedViews(presets: Record<string, FilterPreset>): [string, FilterPreset][] {
	return Object.entries(presets).filter(([, p]) => !!p.tab);
}

/**
 * Bar at the right of the tab row: jump to a saved view (tab, its settings,
 * filter and selection), save the current one, delete the chosen one.
 */
export class ViewsBar {
	private current = "";

	constructor(private host: ViewsHost) {}

	render(parent: HTMLElement) {
		parent.empty();
		const state = this.host.session.state;
		if (!state) return;
		const views = savedViews(state.config.presets);
		if (this.current && !state.config.presets[this.current]) this.current = "";
		const sel = parent.createEl("select", { cls: "dropdown tf-views-select", attr: { "aria-label": "Saved views" } });
		sel.createEl("option", { value: "", text: views.length ? "Views …" : "No saved views" });
		for (const [id, p] of views) sel.createEl("option", { value: id, text: p.label }).selected = id === this.current;
		sel.addEventListener("change", () => {
			this.current = sel.value;
			if (sel.value) this.apply(sel.value);
			this.render(parent);
		});
		const save = parent.createEl("button", { cls: "tf-btn tf-icon-btn", attr: { "aria-label": "Save view (tab, its settings and the filter)" } });
		setIcon(save, "bookmark-plus");
		save.addEventListener("click", () => this.save(parent));
		if (this.current) {
			const del = parent.createEl("button", { cls: "tf-btn tf-icon-btn", attr: { "aria-label": "Delete view" } });
			setIcon(del, "trash");
			del.addEventListener("click", () => this.remove(this.current));
		}
	}

	apply(id: string) {
		const p = this.host.session.state?.config.presets[id];
		if (!p) return;
		this.current = id;
		this.host.session.store.setFilter(p.filter, p.scope ?? null);
		if (p.tab && this.host.isTab(p.tab)) this.host.openTab(p.tab, p.view);
	}

	private save(parent: HTMLElement) {
		const { session, plugin } = this.host;
		const cur = this.current ? session.state?.config.presets[this.current]?.label ?? "" : "";
		new PromptModal(this.host.app, "Save view", "Name", cur, async (name) => {
			const state = session.data();
			const store = session.store;
			// same name = update that view
			const existing = savedViews(state.config.presets).find(([, p]) => p.label === name)?.[0];
			const id = existing ?? viewId(name);
			const view = this.host.tabState();
			const preset: FilterPreset = {
				label: name,
				filter: cloneFilter(store.filter),
				...(store.scope ? { scope: { label: store.scope.label, keys: [...store.scope.keys] } } : {}),
				tab: this.host.activeTab(),
				...(view ? { view } : {}),
			};
			await plugin.data.saveConfig({ ...state.config, presets: { ...state.config.presets, [id]: preset } });
			this.current = id;
			this.render(parent);
			new Notice(existing ? `View "${name}" updated` : `View "${name}" saved`);
		}).open();
	}

	private remove(id: string) {
		const state = this.host.session.data();
		const p = state.config.presets[id];
		if (!p) return;
		new ConfirmModal(this.host.app, `Delete view "${p.label}"?`, async () => {
			const presets = { ...state.config.presets };
			delete presets[id];
			this.current = "";
			await this.host.plugin.data.saveConfig({ ...state.config, presets });
		}).open();
	}
}
