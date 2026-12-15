import { Notice, Plugin, WorkspaceLeaf } from "obsidian";
import { DEFAULT_SETTINGS, TagFlowSettings, sanitizeSettings } from "./src/settings";
import { TagFlowSettingTab } from "./src/ui/SettingsTab";
import { ImportModal } from "./src/ui/ImportModal";
import { AiScreeningModal } from "./src/ui/AiScreeningModal";
import { AddPaperModal } from "./src/ui/AddPaperModal";
import { DataService } from "./src/DataService";
import { ResearchView, VIEW_TYPE_RESEARCH } from "./src/ui/ResearchView";
import { FilterView, PaperView, VIEW_TYPE_FILTER, VIEW_TYPE_PAPER } from "./src/ui/SideViews";
import { Session } from "./src/ui/Session";
import { registerCodeBlock } from "./src/ui/CodeBlock";

export default class TagFlowPlugin extends Plugin {
	settings: TagFlowSettings = DEFAULT_SETTINGS;
	data!: DataService;
	session!: Session;
	private reloadTimer: number | null = null;

	async onload() {
		this.settings = sanitizeSettings(await this.loadData());
		// Data is loaded lazily when the view opens.
		this.data = new DataService(this);
		this.session = new Session(this.app, this);
		this.registerView(VIEW_TYPE_RESEARCH, (leaf) => new ResearchView(leaf, this));
		this.registerView(VIEW_TYPE_FILTER, (leaf) => new FilterView(leaf, this));
		this.registerView(VIEW_TYPE_PAPER, (leaf) => new PaperView(leaf, this));
		// Page preview of paper notes when hovering papers (with the modifier key).
		this.registerHoverLinkSource(VIEW_TYPE_RESEARCH, { display: "TagFlow Research", defaultMod: true });
		this.addRibbonIcon("git-merge", "Open TagFlow Research", () => this.activateView());
		// Stable command id from 1.x, kept on purpose.
		this.addCommand({
			id: "open-tagflow-graph",
			name: "Open TagFlow Research",
			callback: () => this.activateView(),
		});
		this.addCommand({
			id: "reload-research-data",
			name: "Reload data",
			callback: () => void this.data.reload(),
		});
		this.addCommand({
			id: "add-paper-by-doi",
			name: "Add paper to Zotero by DOI",
			callback: async () => {
				await this.data.ensureLoaded();
				new AddPaperModal(this.app, this.data).open();
			},
		});
		this.addCommand({
			id: "push-extractions-to-zotero",
			name: "Push extractions to Zotero",
			callback: async () => {
				await this.data.ensureLoaded();
				new ImportModal(this.app, this).open();
			},
		});
		this.addCommand({
			id: "add-ai-screening",
			name: "Add AI screening to extraction notes",
			callback: async () => {
				await this.data.ensureLoaded();
				new AiScreeningModal(this.app, this).open();
			},
		});
		this.addCommand({
			id: "export-project",
			name: "Export project overview to Markdown",
			callback: () => void this.exportProject(),
		});
		// Data loads on the first block that is shown, not at startup.
		registerCodeBlock(this);
		this.addSettingTab(new TagFlowSettingTab(this.app, this));
	}

	/** Static export (overview, paper list, timeline) to the project's Export folder. */
	async exportProject() {
		try {
			await this.data.ensureLoaded();
			const paths = await this.data.exportProject();
			new Notice(`Exported ${paths.length} files to ${this.data.exportFolder()}`);
			const overview = paths.find((p) => p.endsWith("/Overview.md"));
			if (overview) void this.app.workspace.openLinkText(overview, "", true);
		} catch (e) {
			new Notice(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	async activateView() {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE_RESEARCH)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getLeaf("tab");
			await leaf.setViewState({ type: VIEW_TYPE_RESEARCH, active: true });
		}
		workspace.revealLeaf(leaf);
		await this.ensureSideViews();
	}

	/** Open filter (left) and paper view (right) once, if they are not open anywhere. */
	async ensureSideViews() {
		const { workspace } = this.app;
		if (!workspace.getLeavesOfType(VIEW_TYPE_FILTER).length) {
			await workspace.getLeftLeaf(false)?.setViewState({ type: VIEW_TYPE_FILTER, active: true });
		}
		if (!workspace.getLeavesOfType(VIEW_TYPE_PAPER).length) {
			await workspace.getRightLeaf(false)?.setViewState({ type: VIEW_TYPE_PAPER, active: true });
		}
	}

	async saveSettings() {
		await this.saveData(this.settings);
		// Paths and loader options may have changed; reload once typing stops.
		if (this.reloadTimer !== null) window.clearTimeout(this.reloadTimer);
		this.reloadTimer = window.setTimeout(() => {
			this.reloadTimer = null;
			if (this.data.state || this.app.workspace.getLeavesOfType(VIEW_TYPE_RESEARCH).length) void this.data.reload();
		}, 600);
	}

	onunload() {
		if (this.reloadTimer !== null) window.clearTimeout(this.reloadTimer);
	}
}
