import { App, Modal, Notice, Setting } from "obsidian";
import type TagFlowPlugin from "../../main";
import { ImportPlan, extractionNoteHtml, extractionYaml, planImport } from "../zotero/notes";
import { ZoteroClient } from "../zotero/ZoteroClient";

/** Writes extraction notes for papers that so far exist only in the legacy JSON. */
export class ImportModal extends Modal {
	private count = 3;

	constructor(app: App, private plugin: TagFlowPlugin) {
		super(app);
	}

	private plan(): ImportPlan | null {
		const s = this.plugin.data.state;
		if (!s?.project) return null;
		return planImport(s.legacy, (k) => s.notes.has(k), (k) => !!s.notes.get(k)?.extraction?.record);
	}

	onOpen() {
		this.titleEl.setText("Extraktionen nach Zotero übertragen");
		this.render();
	}

	private render() {
		const { contentEl } = this;
		contentEl.empty();
		const s = this.plugin.data.state;
		const plan = this.plan();
		if (!s?.project || !plan) {
			contentEl.createEl("p", { text: "Kein Projekt geladen. Lege zuerst eine Projektnotiz an (Einstellungen → Projektnotiz)." });
			return;
		}
		const p = s.project;
		contentEl.createEl("p", {
			text: `Projekt „${p.name}“, Bibliothek ${p.library}. Je Paper entsteht in Zotero eine Kind-Notiz „TagFlow · ${p.name}“ mit dem YAML-Block. Bestehende Notizen werden nicht verändert.`,
		});
		const ul = contentEl.createEl("ul");
		ul.createEl("li", { text: `${plan.todo.length} Paper zu übertragen` });
		ul.createEl("li", { text: `${plan.alreadyInZotero.length} haben schon eine Extraktionsnotiz` });
		if (plan.excluded.length) ul.createEl("li", { text: `${plan.excluded.length} ausgeschlossen (keine Notiz)` });
		if (plan.withoutNote.length) ul.createEl("li", { text: `${plan.withoutNote.length} ohne ZotFlow-Notiz (nicht in der Bibliothek?): ${plan.withoutNote.slice(0, 8).join(", ")}` });
		if (plan.notExtracted.length) ul.createEl("li", { text: `${plan.notExtracted.length} ohne Extraktion` });
		if (!plan.todo.length) return;

		new Setting(contentEl)
			.setName("Anzahl in diesem Durchgang")
			.setDesc("Zum Testen erst wenige Paper übertragen, in ZotFlow synchronisieren und die Notizen prüfen.")
			.addText((t) =>
				t.setValue(String(this.count)).onChange((v) => {
					const n = Number(v);
					if (Number.isFinite(n) && n > 0) this.count = Math.min(Math.floor(n), plan.todo.length);
				})
			);
		const first = plan.todo[0];
		const d = contentEl.createEl("details");
		d.createEl("summary", { text: `Probelauf: Notiz für ${first.key}` });
		d.createEl("pre", { cls: "tf-import-preview", text: extractionYaml(first.record, p.schema, this.plugin.data.yaml) });

		const status = contentEl.createDiv({ cls: "tf-muted" });
		new Setting(contentEl).addButton((b) =>
			b
				.setButtonText("Übertragen")
				.setCta()
				.onClick(async () => {
					const st = this.plugin.settings;
					if (!st.allowNetwork || !st.zoteroApiKey) {
						new Notice("Netzwerkzugriff und API-Schlüssel in den Einstellungen freigeben (Zotero und Netzwerk).");
						return;
					}
					b.setDisabled(true);
					try {
						const client = new ZoteroClient(st.zoteroApiKey, p.library);
						const access = await client.checkAccess();
						if (!access.write) throw new Error(`Der Schlüssel hat kein Schreibrecht für ${p.library}.`);
						const batch = plan.todo.slice(0, this.count);
						const res = await client.createNotes(
							batch.map((e) => ({ parentKey: e.key, html: extractionNoteHtml(p.name, e.record, p.schema, this.plugin.data.yaml) })),
							(n) => status.setText(`${n} / ${batch.length} gesendet …`)
						);
						status.setText(`${res.created.length} Notizen angelegt, ${res.failed.length} fehlgeschlagen.`);
						for (const f of res.failed) contentEl.createDiv({ cls: "tf-chip tf-chip-warn", text: `${f.parentKey}: ${f.message}` });
						new Notice(`TagFlow: ${res.created.length} Extraktionsnotizen in Zotero angelegt. ZotFlow-Sync wird angestoßen.`);
						runZotflowSync(this.app);
					} catch (e) {
						status.setText(e instanceof Error ? e.message : String(e));
					} finally {
						b.setDisabled(false);
					}
				})
		);
	}

	onClose() {
		this.contentEl.empty();
	}
}

/** Ask ZotFlow to sync, if it is installed. */
export function runZotflowSync(app: App): boolean {
	const commands = (app as unknown as { commands?: { executeCommandById(id: string): boolean } }).commands;
	return !!commands?.executeCommandById("zotflow:sync-all-libraries");
}
