import { Plugin, WorkspaceLeaf } from "obsidian";
import { DEFAULT_SETTINGS, TagFlowSettings, sanitizeSettings } from "./src/settings";
import { TagFlowSettingTab } from "./src/ui/SettingsTab";
import { ResearchView, VIEW_TYPE_RESEARCH } from "./src/ui/ResearchView";

export default class TagFlowPlugin extends Plugin {
	settings: TagFlowSettings = DEFAULT_SETTINGS;

	async onload() {
		this.settings = sanitizeSettings(await this.loadData());
		this.registerView(VIEW_TYPE_RESEARCH, (leaf) => new ResearchView(leaf, this));
		this.addRibbonIcon("git-merge", "TagFlow Research öffnen", () => this.activateView());
		// Stable command id from 1.x, kept on purpose.
		this.addCommand({
			id: "open-tagflow-graph",
			name: "TagFlow Research öffnen",
			callback: () => this.activateView(),
		});
		this.addSettingTab(new TagFlowSettingTab(this.app, this));
	}

	async activateView() {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE_RESEARCH)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getLeaf("tab");
			await leaf.setViewState({ type: VIEW_TYPE_RESEARCH, active: true });
		}
		workspace.revealLeaf(leaf);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
