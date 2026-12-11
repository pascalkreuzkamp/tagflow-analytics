import { App, PluginSettingTab, Setting } from "obsidian";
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

		new Setting(containerEl).setName("Datenquellen").setHeading();
		new Setting(containerEl)
			.setName("Extraktionsdatei")
			.setDesc("Pfad der extraction_all.json im Vault. Wird nur gelesen, nie geschrieben.")
			.addText((t) =>
				t.setPlaceholder(DEFAULT_SETTINGS.extractionPath).setValue(s.extractionPath).onChange(async (v) => {
					s.extractionPath = v.trim() || DEFAULT_SETTINGS.extractionPath;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Ordner der Papernotizen")
			.setDesc("Ordner mit den ZotFlow-Notizen (Verknüpfung über zotero-key). Wird nur gelesen.")
			.addText((t) =>
				t.setPlaceholder(DEFAULT_SETTINGS.notesFolder).setValue(s.notesFolder).onChange(async (v) => {
					s.notesFolder = v.trim();
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Konfigurationsdatei")
			.setDesc("tagflow-config.json mit Gruppen, Lücken, geplantem Paper und Presets. Leer = neben der Extraktionsdatei. Wird beim ersten Start angelegt.")
			.addText((t) =>
				t.setPlaceholder(resolveConfigPath({ ...s, configPath: "" })).setValue(s.configPath).onChange(async (v) => {
					s.configPath = v.trim();
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Zitationsdatei")
			.setDesc("citations.json aus scripts/build_citations.py. Leer = neben der Extraktionsdatei. Optional.")
			.addText((t) =>
				t.setPlaceholder(resolveCitationsPath({ ...s, citationsPath: "" })).setValue(s.citationsPath).onChange(async (v) => {
					s.citationsPath = v.trim();
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Ausgeschlossene Paper zeigen")
			.setDesc("Lädt auch die nach der Extraktion ausgeschlossenen Paper, als eigene graue Gruppe.")
			.addToggle((t) =>
				t.setValue(s.showExcluded).onChange(async (v) => {
					s.showExcluded = v;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl).setName("Matrix").setHeading();
		new Setting(containerEl)
			.setName("Schwelle „dünn“")
			.setDesc("Zellen mit 1 bis zu dieser Zahl von Papern gelten als dünn. 0 markiert nur leere Zellen.")
			.addSlider((sl) =>
				sl.setLimits(0, 10, 1).setValue(s.thinThreshold).setDynamicTooltip().onChange(async (v) => {
					s.thinThreshold = v;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl).setName("Graph und Nachbarn").setHeading();
		new Setting(containerEl)
			.setName("Kanten je Paper (k)")
			.addSlider((sl) =>
				sl.setLimits(1, 15, 1).setValue(s.graphK).setDynamicTooltip().onChange(async (v) => {
					s.graphK = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Schwelle für Brücken")
			.setDesc("Anteil der Nachbarn aus anderen Themen, ab dem ein Paper als Brücke gilt.")
			.addSlider((sl) =>
				sl.setLimits(0.3, 1, 0.05).setValue(s.bridgeThreshold).setDynamicTooltip().onChange(async (v) => {
					s.bridgeThreshold = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Zoomstufe für Beschriftungen")
			.setDesc("Ab dieser Zoomstufe werden Kurznamen gezeichnet. Bei Hover immer.")
			.addSlider((sl) =>
				sl.setLimits(0.5, 8, 0.5).setValue(s.labelZoom).setDynamicTooltip().onChange(async (v) => {
					s.labelZoom = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Anzahl Nachbarn")
			.addSlider((sl) =>
				sl.setLimits(5, 50, 1).setValue(s.neighborsK).setDynamicTooltip().onChange(async (v) => {
					s.neighborsK = v;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl).setName("Lesestatus (Reading List+)").setHeading();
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
			.setName("Feld im Extra-Feld")
			.setDesc("Name des Felds im Zotero-Feld Extra (Reading List+: Read_Status). Gelesen wird es aus dem Frontmatter, entweder als read_status oder aus extra.")
			.addText((t) =>
				t.setValue(s.readStatusField).onChange(async (v) => {
					s.readStatusField = v.trim() || DEFAULT_SETTINGS.readStatusField;
					await this.plugin.saveSettings();
				})
			);
		list("Gilt als gelesen", "Status, durch Komma getrennt.", "readDone");
		list("Gilt als in Arbeit", "Status, durch Komma getrennt.", "readActive");
		list("Nicht lesen", "Status, die aus der Leseempfehlung fallen.", "readSkip");

		new Setting(containerEl).setName("Zotero-Tags").setHeading();
		new Setting(containerEl)
			.setName("Tag-Facette")
			.setDesc("Zeigt eine Facette für Zotero-Tags aus den erlaubten Namensräumen. Alle anderen Tags werden ignoriert.")
			.addToggle((t) =>
				t.setValue(s.tagFacet).onChange(async (v) => {
					s.tagFacet = v;
					await this.plugin.saveSettings();
				})
			);
		new Setting(containerEl)
			.setName("Erlaubte Namensräume")
			.setDesc("Durch Komma getrennt, ohne # und Schrägstrich.")
			.addText((t) =>
				t.setValue(s.tagNamespaces.join(", ")).onChange(async (v) => {
					s.tagNamespaces = v.split(",").map((x) => x.trim().replace(/^#/, "").replace(/\/$/, "")).filter(Boolean);
					await this.plugin.saveSettings();
				})
			);
	}
}
