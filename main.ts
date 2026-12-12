import { Plugin, ItemView, WorkspaceLeaf, PluginSettingTab, Setting } from 'obsidian';
import { TagGraphView, VIEW_TYPE_TAG_GRAPH } from './src/view';

// Settings Interface
interface TagFlowSettings {
	hiddenCategories: string[];
	nodeSize: number;
	showAuthors: boolean;
	sizeByRelevance: boolean;
	minRelevance: number;
	colorBy: 'domain' | 'prefix' | 'type';
	hiddenContribTypes: string[];
	folderFilter: string;
	allowedTagPrefixes: string[];
}

const DEFAULT_SETTINGS: TagFlowSettings = {
	hiddenCategories: [],
	nodeSize: 1,
	showAuthors: true,
	sizeByRelevance: true,
	minRelevance: 1,
	colorBy: 'domain',
	hiddenContribTypes: [],
	folderFilter: 'Paper Collection',
	allowedTagPrefixes: ['DOM/', 'CON/', 'MET/', 'HW/', 'ARC/', 'FRA/', 'TOL/']
}

export default class TagFlowPlugin extends Plugin {
	settings: TagFlowSettings;

	async onload() {
		await this.loadSettings();

		// 1. Register View
		this.registerView(
			VIEW_TYPE_TAG_GRAPH,
			(leaf) => new TagGraphView(leaf, this)
		);

		// 1.5 Register as hover link source for previews
		this.registerHoverLinkSource(VIEW_TYPE_TAG_GRAPH, {
			display: 'TagFlow Graph',
			defaultMod: true,
		});

		// 2. Ribbon Icon
		this.addRibbonIcon('git-merge', 'Open TagFlow Graph', () => {
			this.activateView();
		});

		// 3. Command
		this.addCommand({
			id: 'open-tagflow-graph',
			name: 'Open TagFlow Analytics Graph',
			callback: () => {
				this.activateView();
			}
		});

		// 4. Settings Tab
		this.addSettingTab(new TagFlowSettingTab(this.app, this));
	}

	async activateView() {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(VIEW_TYPE_TAG_GRAPH);

		if (leaves.length > 0) {
			leaf = leaves[0];
		} else {
			leaf = workspace.getLeaf('tab');
			await leaf.setViewState({ type: VIEW_TYPE_TAG_GRAPH, active: true });
		}
		workspace.revealLeaf(leaf!);
	}

	onunload() {

	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
		// Refresh view if open
		const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_TAG_GRAPH);
		leaves.forEach(leaf => {
			const view = leaf.view as TagGraphView;
			view.refreshData();
			view.updateGraph();
		});
	}
}

class TagFlowSettingTab extends PluginSettingTab {
	plugin: TagFlowPlugin;

	constructor(app: any, plugin: TagFlowPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl('h2', { text: 'TagFlow Analytics settings' });

		// Data sources
		containerEl.createEl('h3', { text: 'Data sources' });

		new Setting(containerEl)
			.setName('Folder filter')
			.setDesc('Only include files from this folder. Leave empty for the whole vault. Example: "Research/Paper Collection".')
			.addText(text => text
				.setPlaceholder('Paper Collection')
				.setValue(this.plugin.settings.folderFilter)
				.onChange(async (value) => {
					this.plugin.settings.folderFilter = value.trim();
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Allowed tag prefixes')
			.setDesc('Comma separated list of tag prefixes shown in the graph, for example "DOM/, CON/, MET/".')
			.addTextArea(text => text
				.setPlaceholder('DOM/, CON/, MET/, HW/, ARC/, FRA/, TOL/')
				.setValue(this.plugin.settings.allowedTagPrefixes.join(', '))
				.onChange(async (value) => {
					this.plugin.settings.allowedTagPrefixes = value
						.split(',')
						.map(s => s.trim())
						.filter(s => s.length > 0);
					await this.plugin.saveSettings();
				}));

		// Display
		containerEl.createEl('h3', { text: 'Display' });

		new Setting(containerEl)
			.setName('Node size')
			.setDesc('Multiplier for the node radius.')
			.addSlider(slider => slider
				.setLimits(0.5, 3, 0.1)
				.setValue(this.plugin.settings.nodeSize)
				.setDynamicTooltip()
				.onChange(async (value) => {
					this.plugin.settings.nodeSize = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Show authors')
			.setDesc('Show or hide author nodes.')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.showAuthors)
				.onChange(async (value) => {
					this.plugin.settings.showAuthors = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Size by relevance')
			.setDesc('Scale paper nodes by their relevance score (1 to 10).')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.sizeByRelevance)
				.onChange(async (value) => {
					this.plugin.settings.sizeByRelevance = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Minimum relevance')
			.setDesc('Papers below this score are hidden.')
			.addSlider(slider => slider
				.setLimits(1, 10, 1)
				.setValue(this.plugin.settings.minRelevance)
				.setDynamicTooltip()
				.onChange(async (value) => {
					this.plugin.settings.minRelevance = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Color by')
			.setDesc('How nodes are grouped into colors.')
			.addDropdown(dropdown => dropdown
				.addOption('domain', 'Research domain')
				.addOption('prefix', 'Tag prefix')
				.addOption('type', 'Contribution type')
				.setValue(this.plugin.settings.colorBy)
				.onChange(async (value: string) => {
					this.plugin.settings.colorBy = value as 'domain' | 'prefix' | 'type';
					await this.plugin.saveSettings();
				}));

		// Filters
		containerEl.createEl('h3', { text: 'Filter' });

		new Setting(containerEl)
			.setName('Hidden categories')
			.setDesc('Comma separated list of categories or groups to hide.')
			.addTextArea(text => text
				.setPlaceholder('HW, TOL')
				.setValue(this.plugin.settings.hiddenCategories.join(', '))
				.onChange(async (value) => {
					this.plugin.settings.hiddenCategories = value.split(',').map(s => s.trim()).filter(s => s.length > 0);
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Hidden contribution types')
			.setDesc('Comma separated (empirical, theoretical, survey, benchmark, tool, framework).')
			.addTextArea(text => text
				.setPlaceholder('survey, benchmark')
				.setValue(this.plugin.settings.hiddenContribTypes.join(', '))
				.onChange(async (value) => {
					this.plugin.settings.hiddenContribTypes = value.split(',').map(s => s.trim()).filter(s => s.length > 0);
					await this.plugin.saveSettings();
				}));
	}
}
