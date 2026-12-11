import { App, Modal, Notice, Setting } from "obsidian";
import { FIELD_BY_ID, resolveField } from "../data/fields";
import { orderedValues } from "../data/store";
import type { DataState } from "../DataService";
import type { PlannedPaper } from "../types";
import { valueLabel } from "./common";

/** Dimensions of the planned-paper profile, stored under their short codes. */
export const PROFILE_FIELDS = ["D1", "D2", "D3", "D4", "D5", "D7", "D8a", "D8b", "D9", "D11", "D12", "D13", "D15", "D16", "X1", "X2"];

/** Simple form: one multi-select (checkbox list) per dimension, plus name and topic. */
export class ProfileModal extends Modal {
	private draft: PlannedPaper;

	constructor(app: App, private state: DataState, private onSave: (p: PlannedPaper) => Promise<void>) {
		super(app);
		const pp = state.config.planned_paper;
		const values: Record<string, string[]> = {};
		for (const [f, v] of Object.entries(pp.values)) {
			const id = resolveField(f);
			const short = PROFILE_FIELDS.find((s) => resolveField(s) === id) ?? f;
			values[short] = [...new Set([...(values[short] ?? []), ...v])];
		}
		this.draft = { label: pp.label, topic: pp.topic, values };
	}

	onOpen() {
		this.modalEl.addClass("tf-profile-modal");
		this.titleEl.setText("Geplantes Paper bearbeiten");
		const { contentEl } = this;
		const corpus = this.state.corpus;
		new Setting(contentEl).setName("Name").addText((t) => t.setValue(this.draft.label).onChange((v) => (this.draft.label = v)));
		new Setting(contentEl).setName("Thema").addDropdown((d) => {
			d.addOption("", "– kein Thema –");
			for (const t of corpus.order.topic ?? []) d.addOption(t, t);
			d.setValue(this.draft.topic ?? "").onChange((v) => (this.draft.topic = v || undefined));
		});
		const grid = contentEl.createDiv({ cls: "tf-profile-grid" });
		for (const short of PROFILE_FIELDS) {
			const id = resolveField(short) as string;
			const def = FIELD_BY_ID.get(id);
			const box = grid.createEl("details", { cls: "tf-profile-field" });
			const chosen = new Set(this.draft.values[short] ?? []);
			if (chosen.size) box.open = true;
			const sum = box.createEl("summary");
			const updateSummary = () => sum.setText(`${short} ${def?.label ?? ""}${chosen.size ? ` (${chosen.size})` : ""}`);
			updateSummary();
			const values = orderedValues(corpus.papers, id, corpus.order[id]).filter((v) => v !== "other");
			for (const v of values) {
				const l = box.createEl("label", { cls: "tf-check" });
				const c = l.createEl("input", { type: "checkbox" });
				c.checked = chosen.has(v);
				l.appendText(valueLabel(this.state, id, v));
				c.addEventListener("change", () => {
					if (c.checked) chosen.add(v);
					else chosen.delete(v);
					this.draft.values[short] = values.filter((x) => chosen.has(x));
					if (this.draft.values[short].length === 0) delete this.draft.values[short];
					updateSummary();
				});
			}
		}
		new Setting(contentEl)
			.addButton((b) => b.setButtonText("Abbrechen").onClick(() => this.close()))
			.addButton((b) =>
				b
					.setButtonText("Speichern")
					.setCta()
					.onClick(async () => {
						this.close();
						await this.onSave(this.draft);
						new Notice("Profil gespeichert");
					})
			);
	}

	onClose() {
		this.contentEl.empty();
	}
}
