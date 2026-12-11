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
		this.contentEl.createDiv({ cls: "tagflow-empty", text: "TagFlow Research: Daten werden geladen …" });
	}
}
