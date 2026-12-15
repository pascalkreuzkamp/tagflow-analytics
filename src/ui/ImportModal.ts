import { App, Modal, Notice, Setting } from "obsidian";
import type TagFlowPlugin from "../../main";
import { ImportPlan, extractionNoteHtml, extractionYaml, planImport } from "../zotero/notes";
import { ZoteroClient } from "../zotero/ZoteroClient";
import { runZotflowSync } from "../zotero/sync";

/** Writes extraction notes for papers that so far exist only in the legacy JSON. */
export class ImportModal extends Modal {
	private count = 3;

	constructor(app: App, private plugin: TagFlowPlugin) {
		super(app);
	}

	private plan(): ImportPlan | null {
		const s = this.plugin.data.state;
		if (!s?.project) return null;
		const created = this.plugin.data.created;
		return planImport(s.legacy, (k) => s.notes.has(k), (k) => !!s.notes.get(k)?.extraction?.record || created.has(k));
	}

	onOpen() {
		this.titleEl.setText("Push extractions to Zotero");
		this.render();
	}

	private render() {
		const { contentEl } = this;
		contentEl.empty();
		const s = this.plugin.data.state;
		const plan = this.plan();
		if (!s?.project || !plan) {
			contentEl.createEl("p", { text: "No project loaded. Create a project note first (Settings → Project note)." });
			return;
		}
		const p = s.project;
		contentEl.createEl("p", {
			text: `Project "${p.name}", library ${p.library}. For each paper a child note "TagFlow · ${p.name}" with the YAML block is created in Zotero. Existing notes are not changed.`,
		});
		const ul = contentEl.createEl("ul");
		ul.createEl("li", { text: `${plan.todo.length} papers to push` });
		ul.createEl("li", { text: `${plan.alreadyInZotero.length} already have an extraction note` });
		if (plan.excluded.length) ul.createEl("li", { text: `${plan.excluded.length} excluded (no note)` });
		if (plan.withoutNote.length) ul.createEl("li", { text: `${plan.withoutNote.length} without ZotFlow note (not in the library?): ${plan.withoutNote.slice(0, 8).join(", ")}` });
		if (plan.notExtracted.length) ul.createEl("li", { text: `${plan.notExtracted.length} without extraction` });
		if (!plan.todo.length) return;

		new Setting(contentEl)
			.setName("Number in this run")
			.setDesc("For a first test, push a few papers, sync ZotFlow and check the notes.")
			.addText((t) =>
				t.setValue(String(this.count)).onChange((v) => {
					const n = Number(v);
					if (Number.isFinite(n) && n > 0) this.count = Math.min(Math.floor(n), plan.todo.length);
				})
			);
		const first = plan.todo[0];
		const d = contentEl.createEl("details");
		d.createEl("summary", { text: `Preview: note for ${first.key}` });
		d.createEl("pre", { cls: "tf-import-preview", text: extractionYaml(first.record, p.schema, this.plugin.data.yaml) });

		const status = contentEl.createDiv({ cls: "tf-muted" });
		new Setting(contentEl).addButton((b) =>
			b
				.setButtonText("Push")
				.setCta()
				.onClick(async () => {
					const st = this.plugin.settings;
					if (!st.allowNetwork || !st.zoteroApiKey) {
						new Notice("Enable network access and set the API key in the settings (Zotero and network).");
						return;
					}
					b.setDisabled(true);
					try {
						const client = new ZoteroClient(st.zoteroApiKey, p.library);
						const access = await client.checkAccess();
						if (!access.write) throw new Error(`The key has no write access to ${p.library}.`);
						const batch = plan.todo.slice(0, this.count);
						const res = await client.createNotes(
							batch.map((e) => ({ parentKey: e.key, html: extractionNoteHtml(p.name, e.record, p.schema, this.plugin.data.yaml) })),
							(n) => status.setText(`${n} / ${batch.length} sent …`)
						);
						status.setText(`${res.created.length} notes created, ${res.failed.length} failed.`);
						for (const c of res.created) this.plugin.data.created.add(c.parentKey);
						for (const f of res.failed) contentEl.createDiv({ cls: "tf-chip tf-chip-warn", text: `${f.parentKey}: ${f.message}` });
						new Notice(`TagFlow: ${res.created.length} extraction notes created in Zotero. Starting ZotFlow sync.`);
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
