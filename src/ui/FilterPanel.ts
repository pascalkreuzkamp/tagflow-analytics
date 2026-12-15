import { Notice, setIcon } from "obsidian";
import { FIELDS, FieldDef } from "../data/fields";
import { cloneFilter, facetCounts, isFilterEmpty, modeOf, orderedValues } from "../data/store";
import { ViewContext, button, fieldLabel, select } from "./common";
import { ConfirmModal, PromptModal } from "./PromptModal";

const STATE_CLS: Record<string, string> = { "1": "is-must", "-1": "is-not" };
const STATE_ICON: Record<string, string> = { "1": "plus", "-1": "minus" };

/** Left column: count, reset, presets, search, scope chip and one facet per dimension. */
export class FilterPanel {
	private open = new Set<string>(["topic"]);
	private moreOpen = false;
	private facetsEl!: HTMLElement;
	private headEl!: HTMLElement;
	private searchEl!: HTMLInputElement;
	private searchTimer: number | null = null;
	private presetId = "";

	constructor(private ctx: ViewContext, private root: HTMLElement) {}

	mount() {
		this.root.empty();
		this.headEl = this.root.createDiv({ cls: "tf-filter-head" });
		const search = this.root.createDiv({ cls: "tf-filter-search" });
		this.searchEl = search.createEl("input", {
			type: "search",
			placeholder: "Search title, key finding, evidence …",
		});
		this.searchEl.value = this.ctx.store.filter.search;
		this.searchEl.addEventListener("input", () => {
			if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
			this.searchTimer = window.setTimeout(() => this.ctx.store.setSearch(this.searchEl.value), 200);
		});
		this.facetsEl = this.root.createDiv({ cls: "tf-facets" });
		this.update();
	}

	destroy() {
		if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
	}

	update() {
		const { store } = this.ctx;
		const state = this.ctx.data();
		const all = state.corpus.papers;
		const n = this.ctx.filtered().length;
		if (this.searchEl && document.activeElement !== this.searchEl) this.searchEl.value = store.filter.search;

		this.headEl.empty();
		const top = this.headEl.createDiv({ cls: "tf-count-row" });
		top.createSpan({ cls: "tf-count", text: `${n} of ${all.length}` });
		const reset = button(top, "Reset", () => {
			this.presetId = "";
			store.reset();
		});
		reset.disabled = isFilterEmpty(store.filter) && !store.scope;

		// presets with a tab are saved views; they live in the views bar of the research view
		const presets = Object.fromEntries(Object.entries(state.config.presets).filter(([, p]) => !p.tab));
		const row = this.headEl.createDiv({ cls: "tf-preset-row" });
		select(
			row,
			[{ value: "", label: "Choose preset …" }, ...Object.entries(presets).map(([id, p]) => ({ value: id, label: p.label }))],
			this.presetId,
			(id) => {
				this.presetId = id;
				const p = presets[id];
				if (p) store.setFilter(p.filter, p.scope ?? null);
			}
		);
		const save = row.createEl("button", { cls: "tf-btn tf-icon-btn", attr: { "aria-label": "Save filter as preset" } });
		setIcon(save, "save");
		save.addEventListener("click", () => this.savePreset());
		if (this.presetId && presets[this.presetId]) {
			const del = row.createEl("button", { cls: "tf-btn tf-icon-btn", attr: { "aria-label": "Delete preset" } });
			setIcon(del, "trash");
			del.addEventListener("click", () => this.deletePreset(this.presetId));
		}

		if (store.scope) {
			const chip = this.headEl.createDiv({ cls: "tf-scope" });
			chip.createSpan({ text: `Selection: ${store.scope.label} (${store.scope.keys.length})` });
			const x = chip.createEl("button", { cls: "tf-btn tf-icon-btn", attr: { "aria-label": "Clear selection" } });
			setIcon(x, "x");
			x.addEventListener("click", () => store.setScope(null));
		}

		this.renderFacets();
	}

	private renderFacets() {
		const { store } = this.ctx;
		const s = this.ctx.plugin.settings;
		const scrollTop = this.root.scrollTop;
		this.facetsEl.empty();
		const more: FieldDef[] = [];
		for (const f of FIELDS) {
			if (!f.facet) continue;
			if (f.id === "tags" && !s.tagFacet) continue;
			if (f.id === "inclusion" && !s.showExcluded) continue;
			if (f.id === "ai" && !this.ctx.data().corpus.papers.some((p) => p.ai)) continue;
			if (f.facet === "more") more.push(f);
			else this.renderFacet(f, this.facetsEl);
		}
		if (more.length) {
			const active = more.filter((f) => Object.keys(store.filter.facets[f.id] ?? {}).length > 0).length;
			const isOpen = this.moreOpen || active > 0;
			const sec = this.facetsEl.createDiv({ cls: "tf-facets-more" });
			const head = sec.createDiv({ cls: "tf-facet-head tf-more-head" });
			setIcon(head.createSpan({ cls: "tf-caret" }), isOpen ? "chevron-down" : "chevron-right");
			head.createSpan({ cls: "tf-facet-title", text: `More fields (${more.length})` });
			if (active) head.createSpan({ cls: "tf-chip tf-chip-accent", text: String(active) });
			head.addEventListener("click", () => {
				this.moreOpen = !isOpen;
				this.renderFacets();
			});
			if (isOpen) for (const f of more) this.renderFacet(f, sec);
		}
		this.root.scrollTop = scrollTop;
	}

	private renderFacet(f: FieldDef, parent: HTMLElement) {
		const state = this.ctx.data();
		const { store } = this.ctx;
		const papers = state.corpus.papers;
		const values = orderedValues(papers, f.id, state.corpus.order[f.id]).filter(
			// schema values that never occur stay visible (they are the interesting zeros),
			// except for open-ended lists
			(v) => f.id !== "tags" || papers.some((p) => p.values.tags.includes(v))
		);
		if (values.length === 0) return;
		const fs = store.filter.facets[f.id] ?? {};
		const active = Object.keys(fs).length;
		const box = parent.createDiv({ cls: "tf-facet" });
		const head = box.createDiv({ cls: "tf-facet-head" });
		const isOpen = this.open.has(f.id) || active > 0;
		const caret = head.createSpan({ cls: "tf-caret" });
		setIcon(caret, isOpen ? "chevron-down" : "chevron-right");
		head.createSpan({ cls: "tf-facet-title", text: fieldLabel(f.id) });
		if (active) head.createSpan({ cls: "tf-chip tf-chip-accent", text: String(active) });
		head.addEventListener("click", () => {
			if (this.open.has(f.id)) this.open.delete(f.id);
			else this.open.add(f.id);
			this.renderFacets();
		});
		if (!isOpen) return;

		const mode = modeOf(store.filter, f.id);
		const tools = box.createDiv({ cls: "tf-facet-tools" });
		const modeBtn = button(tools, mode === "all" ? "AND" : "OR", () => store.setMode(f.id, mode === "all" ? "any" : "all"), "tf-mode");
		modeBtn.setAttr("title", "How the \"must\" values of this facet combine");
		if (active) button(tools, "clear", () => store.setFilter({ ...cloneFilter(store.filter), facets: { ...store.filter.facets, [f.id]: {} } }), "tf-link");

		const counts = facetCounts(papers, store.filter, store.scope, f.id);
		const list = box.createDiv({ cls: "tf-facet-values" });
		for (const v of values) {
			const c = counts.get(v) ?? 0;
			const st = fs[v];
			const row = list.createDiv({ cls: "tf-facet-value" });
			if (c === 0) row.addClass("is-zero");
			if (st !== undefined) row.addClass(STATE_CLS[String(st)]);
			const sw = row.createSpan({ cls: "tf-tristate" });
			if (st !== undefined) setIcon(sw, STATE_ICON[String(st)]);
			const label = this.ctx.label(f.id, v);
			row.createSpan({ cls: "tf-facet-label", text: label }).setAttr("title", v === label ? v : `${label}\n${v}`);
			row.createSpan({ cls: "tf-facet-count", text: String(c) });
			row.setAttr("aria-label", `${label}: neutral → must → must not`);
			row.addEventListener("click", () => store.cycleFacet(f.id, v));
			row.addEventListener("contextmenu", (ev) => {
				ev.preventDefault();
				store.setFacetValue(f.id, v, st === -1 ? null : -1);
			});
		}
	}

	private savePreset() {
		const { store } = this.ctx;
		new PromptModal(this.ctx.app, "Save filter as preset", "Name", "", async (name) => {
			const state = this.ctx.data();
			const id = name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "_").replace(/^_|_$/g, "") || `preset_${Date.now()}`;
			const config = { ...state.config, presets: { ...state.config.presets } };
			config.presets[id] = {
				label: name,
				filter: cloneFilter(store.filter),
				...(store.scope ? { scope: { label: store.scope.label, keys: [...store.scope.keys] } } : {}),
			};
			await this.ctx.plugin.data.saveConfig(config);
			this.presetId = id;
			new Notice(`Preset "${name}" saved`);
		}).open();
	}

	private deletePreset(id: string) {
		const state = this.ctx.data();
		const p = state.config.presets[id];
		if (!p) return;
		new ConfirmModal(this.ctx.app, `Delete preset "${p.label}"?`, async () => {
			const presets = { ...state.config.presets };
			delete presets[id];
			this.presetId = "";
			await this.ctx.plugin.data.saveConfig({ ...state.config, presets });
		}).open();
	}
}
