import { ItemView, WorkspaceLeaf } from "obsidian";
import type TagFlowPlugin from "../../main";

export const VIEW_TYPE_RESEARCH = "tagflow-research-view";

export class ResearchView extends ItemView {
	constructor(leaf: WorkspaceLeaf, private plugin: TagFlowPlugin) {
		super(leaf);
	}

	getViewType() {
		return VIEW_TYPE_RESEARCH;
	}

	getDisplayText() {
		return "TagFlow Research";
	}

	getIcon() {
		return "git-merge";
	}

	async onOpen() {
		this.contentEl.empty();
		this.contentEl.addClass("tagflow-research");
		const msg = this.contentEl.createDiv({ cls: "tagflow-empty", text: "TagFlow Research: Daten werden geladen …" });
		const show = () => {
			const st = this.plugin.data.state;
			if (st) msg.setText(`${st.corpus.papers.length} Paper geladen, ${st.corpus.withoutNote.length} ohne Notiz.`);
		};
		this.register(this.plugin.data.subscribe(show));
		this.register(this.plugin.data.onFailure((p) => msg.setText(p.join("\n"))));
		await this.plugin.data.ensureLoaded();
		show();
	}
}
