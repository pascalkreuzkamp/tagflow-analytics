import { App, Modal, Setting } from "obsidian";

export class PromptModal extends Modal {
	constructor(app: App, private heading: string, private label: string, private value: string, private onSubmit: (v: string) => void | Promise<void>) {
		super(app);
	}

	onOpen() {
		this.titleEl.setText(this.heading);
		let value = this.value;
		const submit = async () => {
			if (!value.trim()) return;
			this.close();
			await this.onSubmit(value.trim());
		};
		new Setting(this.contentEl).setName(this.label).addText((t) => {
			t.setValue(value).onChange((v) => (value = v));
			t.inputEl.addEventListener("keydown", (ev) => {
				if (ev.key === "Enter") void submit();
			});
			window.setTimeout(() => t.inputEl.focus(), 0);
		});
		new Setting(this.contentEl).addButton((b) => b.setButtonText("Speichern").setCta().onClick(() => void submit()));
	}

	onClose() {
		this.contentEl.empty();
	}
}

export class ConfirmModal extends Modal {
	constructor(app: App, private question: string, private onConfirm: () => void | Promise<void>) {
		super(app);
	}

	onOpen() {
		this.titleEl.setText(this.question);
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText("Abbrechen").onClick(() => this.close()))
			.addButton((b) =>
				b
					.setButtonText("Löschen")
					.setWarning()
					.onClick(async () => {
						this.close();
						await this.onConfirm();
					})
			);
	}

	onClose() {
		this.contentEl.empty();
	}
}
