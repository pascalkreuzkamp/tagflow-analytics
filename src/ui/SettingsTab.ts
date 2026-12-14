import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import { ZoteroClient } from "../zotero/ZoteroClient";
import type TagFlowPlugin from "../../main";
import { DEFAULT_SETTINGS, resolveCitationsPath, resolveConfigPath } from "../settings";

export class TagFlowSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: TagFlowPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.settings;
		containerEl.empty();

		new Setting(containerEl).setName("Data sources").setHeading();
		new Setting(containerEl)
			.setName("Project note")
			.setDesc("Note with schema, gaps and presets of the active project.")
			.addText((t) =>
				t.setPlaceholder(DEFAULT_SETTINGS.projectPath).setValue(s.projectPath).onChange(async (v) => {
					s.projectPath = v.trim();
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Legacy extraction file (transition)")
			.setDesc("extraction_all.json for papers that have no extraction note in Zotero yet. Read only. Empty = not used.")
			.addText((t) =>
				t.setValue(s.extractionPath).onChange(async (v) => {
					s.extractionPath = v.trim();
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Paper notes folder")
			.setDesc("Folder with the ZotFlow notes (linked by zotero-key). Read only.")
			.addText((t) =>
				t.setPlaceholder(DEFAULT_SETTINGS.notesFolder).setValue(s.notesFolder).onChange(async (v) => {
					s.notesFolder = v.trim();
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Configuration file")
			.setDesc("tagflow-config.json with groups, gaps, planned paper and presets. Empty = next to the extraction file. Created on first start.")
			.addText((t) =>
				t.setPlaceholder(resolveConfigPath({ ...s, configPath: "" })).setValue(s.configPath).onChange(async (v) => {
					s.configPath = v.trim();
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Citations file")
			.setDesc("Reference lists fetched in the Citations tab. Empty = citations.json in the project folder.")
			.addText((t) =>
				t.setPlaceholder(resolveCitationsPath({ ...s, citationsPath: "" })).setValue(s.citationsPath).onChange(async (v) => {
					s.citationsPath = v.trim();
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Show excluded and context papers")
			.setDesc("Also loads papers excluded after extraction and the context collections of the project (frontmatter context), shown grey and outside all analyses.")
			.addToggle((t) =>
				t.setValue(s.showExcluded).onChange(async (v) => {
					s.showExcluded = v;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl).setName("Matrix").setHeading();
		new Setting(containerEl)
			.setName("Thin threshold")
			.setDesc("Cells with 1 up to this number of papers count as thin. 0 marks only empty cells.")
			.addSlider((sl) =>
				sl.setLimits(0, 10, 1).setValue(s.thinThreshold).setDynamicTooltip().onChange(async (v) => {
					s.thinThreshold = v;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl).setName("Graph and neighbours").setHeading();
		new Setting(containerEl)
			.setName("Edges per paper (k)")
			.addSlider((sl) =>
				sl.setLimits(1, 15, 1).setValue(s.graphK).setDynamicTooltip().onChange(async (v) => {
					s.graphK = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Bridge threshold")
			.setDesc("Share of neighbours from other topics above which a paper counts as a bridge.")
			.addSlider((sl) =>
				sl.setLimits(0.3, 1, 0.05).setValue(s.bridgeThreshold).setDynamicTooltip().onChange(async (v) => {
					s.bridgeThreshold = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Label zoom level")
			.setDesc("Short names are drawn from this zoom level on. Always on hover.")
			.addSlider((sl) =>
				sl.setLimits(0.5, 8, 0.5).setValue(s.labelZoom).setDynamicTooltip().onChange(async (v) => {
					s.labelZoom = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Number of neighbours")
			.addSlider((sl) =>
				sl.setLimits(5, 50, 1).setValue(s.neighborsK).setDynamicTooltip().onChange(async (v) => {
					s.neighborsK = v;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl).setName("Reading status (Reading List+)").setHeading();
		const list = (name: string, desc: string, key: "readDone" | "readActive" | "readSkip") =>
			new Setting(containerEl)
				.setName(name)
				.setDesc(desc)
				.addText((t) =>
					t.setValue(s[key].join(", ")).onChange(async (v) => {
						s[key] = v.split(",").map((x) => x.trim()).filter(Boolean);
						await this.plugin.saveSettings();
					})
				);
		new Setting(containerEl)
			.setName("Key in the Extra field")
			.setDesc("Name of the key in the Zotero Extra field (Reading List+: Read_Status). It is read from the frontmatter, either as read_status or from extra.")
			.addText((t) =>
				t.setValue(s.readStatusField).onChange(async (v) => {
					s.readStatusField = v.trim() || DEFAULT_SETTINGS.readStatusField;
					await this.plugin.saveSettings();
				})
			);
		list("Counts as read", "Statuses, separated by commas.", "readDone");
		list("Counts as in progress", "Statuses, separated by commas.", "readActive");
		list("Do not read", "Statuses that are left out of reading suggestions.", "readSkip");

		new Setting(containerEl).setName("Zotero tags").setHeading();
		new Setting(containerEl)
			.setName("Tag facet")
			.setDesc("Shows a facet for Zotero tags from the allowed namespaces. All other tags are ignored.")
			.addToggle((t) =>
				t.setValue(s.tagFacet).onChange(async (v) => {
					s.tagFacet = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Allowed namespaces")
			.setDesc("Separated by commas, without # and slash.")
			.addText((t) =>
				t.setValue(s.tagNamespaces.join(", ")).onChange(async (v) => {
					s.tagNamespaces = v.split(",").map((x) => x.trim().replace(/^#/, "").replace(/\/$/, "")).filter(Boolean);
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl).setName("Zotero and network").setHeading();
		containerEl.createEl("p", {
			cls: "setting-item-description",
			text:
				"Without permission TagFlow works fully offline. With permission it writes extraction notes and added papers to your library through the Zotero Web API (api.zotero.org), " +
				"and fetches reference lists from Semantic Scholar and OpenAlex when you select Fetch in the Citations tab. " +
				"Only note contents, Zotero keys, DOIs, arXiv ids and titles of the affected papers are sent. The keys are stored unencrypted in this vault's plugin settings.",
		});
		new Setting(containerEl)
			.setName("Allow network access")
			.addToggle((t) =>
				t.setValue(s.allowNetwork).onChange(async (v) => {
					s.allowNetwork = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Zotero API key")
			.setDesc("Create it at zotero.org → Settings → Security, with write access to the project library.")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setValue(s.zoteroApiKey).onChange(async (v) => {
					s.zoteroApiKey = v.trim();
					await this.plugin.saveSettings();
				});
			})
			.addButton((b) =>
				b.setButtonText("Check").onClick(async () => {
					const lib = this.plugin.data.state?.project?.library;
					if (!s.allowNetwork) return new Notice("Network access is not enabled.");
					if (!lib) return new Notice("No project loaded.");
					try {
						const a = await new ZoteroClient(s.zoteroApiKey, lib).checkAccess();
						new Notice(a.write ? `Key valid, write access to ${lib}.` : a.read ? `Read access only for ${lib}.` : `No access to ${lib}.`);
					} catch (e) {
						new Notice(e instanceof Error ? e.message : String(e));
					}
				})
			);
		new Setting(containerEl)
			.setName("Semantic Scholar API key (optional)")
			.setDesc(
				"Citations are fetched from Semantic Scholar (api.semanticscholar.org) and OpenAlex (api.openalex.org); only DOIs, arXiv ids and titles of the included papers are sent. Without a key the shared rate limit applies and fetching is slower."
			)
			.addText((t) => {
				t.inputEl.type = "password";
				t.setValue(s.s2ApiKey).onChange(async (v) => {
					s.s2ApiKey = v.trim();
					await this.plugin.saveData(s);
				});
			});
		new Setting(containerEl)
			.setName("OpenAlex API key (optional)")
			.setDesc("Used only for papers without a reference list on Semantic Scholar.")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setValue(s.openAlexKey).onChange(async (v) => {
					s.openAlexKey = v.trim();
					await this.plugin.saveData(s);
				});
			});
	}
}
