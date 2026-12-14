import { App, Modal, Notice } from "obsidian";

/** Shows a generated text (a prompt) with a copy button. */
export class CopyTextModal extends Modal {
	constructor(app: App, private heading: string, private text: string, private hint = "") {
		super(app);
	}

	onOpen() {
		this.titleEl.setText(this.heading);
		this.modalEl.addClass("tf-text-modal");
		const c = this.contentEl;
		if (this.hint) c.createDiv({ cls: "tf-muted tf-small", text: this.hint });
		const ta = c.createEl("textarea", { cls: "tf-text-area" });
		ta.value = this.text;
		ta.readOnly = true;
		ta.rows = 18;
		const bar = c.createDiv({ cls: "tf-ed-bar" });
		bar.createSpan({ cls: "tf-muted tf-small", text: `${this.text.length.toLocaleString("de-DE")} Zeichen` });
		const copy = bar.createEl("button", { cls: "mod-cta", text: "Kopieren" });
		copy.addEventListener("click", async () => {
			await navigator.clipboard.writeText(this.text);
			new Notice("Prompt kopiert");
			this.close();
		});
	}

	onClose() {
		this.contentEl.empty();
	}
}

/**
 * Text field for an answer pasted from an LLM. `onSubmit` returns error
 * messages to show (the modal stays open) or an empty list to close.
 */
export class PasteModal extends Modal {
	constructor(
		app: App,
		private heading: string,
		private hint: string,
		private onSubmit: (text: string) => string[] | Promise<string[]>,
		private initial = ""
	) {
		super(app);
	}

	onOpen() {
		this.titleEl.setText(this.heading);
		this.modalEl.addClass("tf-text-modal");
		const c = this.contentEl;
		c.createDiv({ cls: "tf-muted tf-small", text: this.hint });
		const ta = c.createEl("textarea", { cls: "tf-text-area", placeholder: "```yaml\n…\n```" });
		ta.rows = 16;
		ta.value = this.initial;
		const errors = c.createEl("ul", { cls: "tf-issues" });
		const bar = c.createDiv({ cls: "tf-ed-bar" });
		const ok = bar.createEl("button", { cls: "mod-cta", text: "Übernehmen" });
		const cancel = bar.createEl("button", { text: "Abbrechen" });
		cancel.addEventListener("click", () => this.close());
		ok.addEventListener("click", async () => {
			errors.empty();
			const res = await this.onSubmit(ta.value);
			if (!res.length) {
				this.close();
				return;
			}
			for (const e of res) errors.createEl("li", { cls: "is-error", text: e });
		});
		window.setTimeout(() => ta.focus(), 0);
	}

	onClose() {
		this.contentEl.empty();
	}
}
