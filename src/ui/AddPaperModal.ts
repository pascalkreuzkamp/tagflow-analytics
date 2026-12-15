import { App, Modal, Notice } from "obsidian";
import type { DataService } from "../DataService";

/** Ask for a DOI, arXiv id or Semantic Scholar link and add the paper to the project's inbox collection. */
export class AddPaperModal extends Modal {
	constructor(app: App, private data: DataService, private initial = "") {
		super(app);
	}

	onOpen() {
		this.titleEl.setText("Add paper to Zotero");
		const c = this.contentEl;
		const inbox = this.data.state?.project?.inbox;
		c.createDiv({
			cls: "tf-muted tf-small",
			text: inbox
				? `DOI, arXiv id or Semantic Scholar link. The paper is created in the Zotero collection "${inbox}" with metadata from Semantic Scholar; ZotFlow then creates its note.`
				: 'Set "inbox" (a Zotero collection path) in the frontmatter of the project note first.',
		});
		const input = c.createEl("input", { type: "text", cls: "tf-add-input", placeholder: "10.48550/arXiv.2411.04983" });
		input.value = this.initial;
		const status = c.createDiv({ cls: "tf-muted tf-small" });
		const bar = c.createDiv({ cls: "tf-ed-bar" });
		const ok = bar.createEl("button", { cls: "mod-cta", text: "Add" });
		bar.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
		const submit = async () => {
			ok.disabled = true;
			status.setText("Looking up …");
			try {
				const msg = await this.data.addPaper(input.value);
				new Notice(`TagFlow: ${msg}`);
				this.close();
			} catch (e) {
				status.setText(e instanceof Error ? e.message : String(e));
			} finally {
				ok.disabled = false;
			}
		};
		ok.addEventListener("click", () => void submit());
		input.addEventListener("keydown", (e) => {
			if (e.key === "Enter") void submit();
		});
		window.setTimeout(() => input.focus(), 0);
	}

	onClose() {
		this.contentEl.empty();
	}
}
