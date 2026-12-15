import { App, Modal, Setting } from "obsidian";
import type TagFlowPlugin from "../../main";
import type { AiScreening } from "../data/aiScreening";
import type { AiScreeningPlan } from "../DataService";

/** Adds the AI style screening from a JSON file to the TagFlow notes in Zotero. */
export class AiScreeningModal extends Modal {
	private path = "";
	private screenings: Map<string, AiScreening> | null = null;
	private titles = new Map<string, string>();
	private error = "";

	constructor(app: App, private plugin: TagFlowPlugin) {
		super(app);
	}

	onOpen() {
		this.titleEl.setText("Add AI screening to extraction notes");
		this.render();
	}

	private jsonFiles(): string[] {
		return this.app.vault
			.getFiles()
			.filter((f) => f.extension === "json")
			.map((f) => f.path)
			.sort();
	}

	private async load(path: string) {
		this.path = path;
		this.screenings = null;
		this.error = "";
		if (path) {
			try {
				const r = await this.plugin.data.readAiScreenings(path);
				this.screenings = r.screenings;
				this.titles = r.titles;
				if (!this.screenings.size) this.error = "No AI screening found in this file (expected {KEY: {score, …}} or papers[].ai_style_signals).";
			} catch (e) {
				this.error = e instanceof Error ? e.message : String(e);
			}
		}
		this.render();
	}

	private render() {
		const { contentEl } = this;
		contentEl.empty();
		const s = this.plugin.data.state;
		if (!s?.project) {
			contentEl.createEl("p", { text: "No project loaded. Create a project note first (Settings → Project note)." });
			return;
		}
		contentEl.createEl("p", {
			text: `Writes the section "ai_screening" into the note "TagFlow · ${s.project.name}" of each paper. The extraction itself is not changed.`,
		});
		const files = this.jsonFiles();
		new Setting(contentEl)
			.setName("JSON file")
			.setDesc("Output of the screening script or an extraction file with ai_style_signals. The file must be in the vault.")
			.addDropdown((d) => {
				d.addOption("", files.length ? "– choose –" : "no JSON files in the vault");
				for (const f of files) d.addOption(f, f);
				d.setValue(this.path).onChange((v) => void this.load(v));
			});
		if (this.error) contentEl.createDiv({ cls: "tf-chip tf-chip-warn", text: this.error });
		if (!this.screenings?.size) return;

		const plan: AiScreeningPlan = this.plugin.data.planAiScreening(this.screenings, this.titles);
		const ul = contentEl.createEl("ul");
		ul.createEl("li", { text: `${this.screenings.size} papers in the file` });
		if (plan.remapped) ul.createEl("li", { text: `${plan.remapped} found by attachment name or title (key differs, e.g. after moving libraries)` });
		ul.createEl("li", { text: `${plan.update.length} notes to update` });
		ul.createEl("li", { text: `${plan.unchanged.length} already up to date` });
		if (plan.notSynced.length) ul.createEl("li", { text: `${plan.notSynced.length} not yet synced (sync ZotFlow first): ${plan.notSynced.slice(0, 8).join(", ")}` });
		if (plan.withoutNote.length) ul.createEl("li", { text: `${plan.withoutNote.length} without extraction note (skipped): ${plan.withoutNote.slice(0, 8).join(", ")}` });
		if (plan.unmatched.length) ul.createEl("li", { text: `${plan.unmatched.length} not found in the vault (skipped): ${plan.unmatched.slice(0, 8).join(", ")}` });
		if (!plan.update.length) return;

		const status = contentEl.createDiv({ cls: "tf-muted" });
		new Setting(contentEl).addButton((b) =>
			b
				.setButtonText(`Write ${plan.update.length} notes`)
				.setCta()
				.onClick(async () => {
					b.setDisabled(true);
					try {
						const res = await this.plugin.data.writeAiScreening(plan.update, (n) => status.setText(`${n} / ${plan.update.length} …`));
						status.setText(`${res.written.length} notes updated, ${res.failed.length} failed. ZotFlow sync started.`);
						for (const f of res.failed) contentEl.createDiv({ cls: "tf-chip tf-chip-warn", text: `${f.key}: ${f.message}` });
					} catch (e) {
						status.setText(e instanceof Error ? e.message : String(e));
						b.setDisabled(false);
					}
				})
		);
	}

	onClose() {
		this.contentEl.empty();
	}
}
