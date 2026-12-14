import { GapResult, evaluateGaps } from "../analysis/gaps";
import type { Paper } from "../types";
import { Notice } from "obsidian";
import { ViewContext, button, checkbox, copyToClipboard, paperLine } from "./common";
import { blockSource, filterForBlock } from "./CodeBlock";
import { assignViewState, pickViewState } from "./viewState";
import type { Tab, UpdateReason } from "./ResearchView";

const STATUS_LABEL: Record<string, string> = {
	open: "open",
	thin: "thin",
	covered: "covered",
	manual: "manual",
	error: "error",
};

/** One card per research gap; status computed live from the config queries. */
export class GapsTab implements Tab {
	private el!: HTMLElement;
	private useFilter = false;
	private expanded = new Set<string>();

	constructor(private ctx: ViewContext) {}

	mount(el: HTMLElement) {
		this.el = el;
	}

	getViewState(): Record<string, unknown> {
		return pickViewState(this, ["useFilter"] as never[]);
	}

	setViewState(state: Record<string, unknown>) {
		assignViewState(this, ["useFilter"] as never[], state);
		this.render();
	}

	destroy() {}

	update(reason: UpdateReason) {
		if (reason === "reference") return;
		if (reason === "filter" && !this.useFilter) return;
		this.render();
	}

	private render() {
		const { ctx } = this;
		const state = ctx.data();
		const scroll = this.el.scrollTop;
		this.el.empty();
		const bar = this.el.createDiv({ cls: "tf-toolbar" });
		const base = this.useFilter ? ctx.filteredNoScope() : state.corpus.papers.filter((p) => p.included);
		checkbox(bar, "Apply global filter", this.useFilter, (v) => {
			this.useFilter = v;
			this.render();
		});
		bar.createSpan({
			cls: "tf-muted",
			text: `Base set: ${base.length} papers · definitions in ${state.configPath.split("/").pop()} (gaps)`,
		});

		button(bar, "Copy code block", () => {
			const { plugin, store } = ctx;
			const filter = this.useFilter ? filterForBlock(plugin, store.filter) : {};
			void copyToClipboard(blockSource(plugin, { view: "gaps", ...filter })).then(() => new Notice("Code block copied"));
		});

		const results = evaluateGaps(state.config.gaps, base, state.config.groups, state.corpus.byKey);
		const grid = this.el.createDiv({ cls: "tf-gap-grid" });
		for (const r of results) this.renderCard(grid, r, base.length);
		if (results.length === 0) this.el.createDiv({ cls: "tf-empty", text: "No gaps defined in the configuration." });
		this.el.scrollTop = scroll;
	}

	private renderCard(parent: HTMLElement, r: GapResult, baseN: number) {
		const { ctx } = this;
		const g = r.gap;
		const card = parent.createDiv({ cls: `tf-gap-card is-${r.status}` });
		const head = card.createDiv({ cls: "tf-gap-head" });
		head.createSpan({ cls: "tf-gap-status", text: STATUS_LABEL[r.status] });
		head.createEl("h4", { text: g.title });
		if (g.question) card.createDiv({ cls: "tf-gap-question", text: g.question });
		if (r.error) card.createDiv({ cls: "tf-chip tf-chip-warn", text: r.error });

		const nums = card.createDiv({ cls: "tf-gap-numbers" });
		if (g.query) {
			const a = nums.createDiv({ cls: "tf-gap-num" });
			a.createDiv({ cls: "tf-gap-big", text: `${r.hits.length}` });
			a.createDiv({ cls: "tf-muted", text: `hits / ${baseN}` });
		}
		if (r.context) {
			const b = nums.createDiv({ cls: "tf-gap-num is-context" });
			b.createDiv({ cls: "tf-gap-big", text: `${r.context.length}` });
			b.createDiv({ cls: "tf-muted", text: `adjacent covered${g.context_label ? ": " + g.context_label : ""}` });
		}
		if (g.thresholds && g.query) {
			nums.createDiv({ cls: "tf-muted tf-small", text: `open ≤ ${g.thresholds.open}, thin ≤ ${g.thresholds.thin}` });
		}
		if (g.note) card.createDiv({ cls: "tf-gap-note", text: g.note });
		if (r.missing.length) card.createDiv({ cls: "tf-chip tf-chip-warn", text: `not in corpus: ${r.missing.join(", ")}` });

		const list = (title: string, papers: Paper[], id: string) => {
			if (papers.length === 0) return;
			const open = this.expanded.has(id) || papers.length <= 6;
			const box = card.createDiv({ cls: "tf-gap-list" });
			const h = box.createDiv({ cls: "tf-gap-list-head", text: `${title} (${papers.length})` });
			if (papers.length > 6) {
				h.addClass("is-toggle");
				h.addEventListener("click", () => {
					if (this.expanded.has(id)) this.expanded.delete(id);
					else this.expanded.add(id);
					this.render();
				});
			}
			const sorted = [...papers].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.shortName.localeCompare(b.shortName));
			for (const p of open ? sorted : sorted.slice(0, 6)) paperLine(ctx, box, p);
			if (!open) box.createDiv({ cls: "tf-muted tf-small", text: `… ${papers.length - 6} more (select the heading)` });
		};
		if (g.query) list("Hits", r.hits, `${g.id}:hits`);
		const hitKeys = new Set(r.hits.map((p) => p.key));
		if (r.context) list("Adjacent", r.context.filter((p) => !hitKeys.has(p.key)), `${g.id}:ctx`);
		if (r.listed.length) list(g.query ? "Listed in the project note" : "Papers", r.listed, `${g.id}:listed`);

		const actions = card.createDiv({ cls: "tf-gap-actions" });
		if (g.matrix?.preset) button(actions, "Show in matrix", () => ctx.openMatrixPreset(g.matrix?.preset ?? "", g.matrix?.filter));
		const hits = g.query ? r.hits : r.listed;
		if (hits.length) button(actions, "Hits as selection", () => ctx.store.setScope({ label: `${g.id} hits`, keys: hits.map((p) => p.key) }));
		button(actions, "Copy code block", () => {
			const block = blockSource(ctx.plugin, { view: "papers", gaps: [g.id], ...(this.useFilter ? filterForBlock(ctx.plugin, ctx.store.filter) : {}) });
			void copyToClipboard(block).then(() => new Notice(`Code block with the papers of ${g.id} copied`));
		});
		if (r.context?.length) {
			button(actions, "Adjacent as selection", () =>
				ctx.store.setScope({ label: `${g.id} adjacent`, keys: (r.context ?? []).map((p) => p.key) })
			);
		}
	}
}
