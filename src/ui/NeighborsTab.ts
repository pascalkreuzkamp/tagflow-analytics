import { Notice, setTooltip } from "obsidian";
import { COVERAGE_SYMBOL, coverage, profileValues, uncoveredCombinations, ZeroCombination } from "../analysis/cooccurrence";
import { normalizeProfile } from "../analysis/similarity";
import { FIELD_BY_ID, OTHER, isInformative, profileFields, resolveField } from "../data/fields";
import { PLANNED_KEY } from "../data/store";
import { tableToMarkdown } from "../export";
import type { Paper } from "../types";
import { ViewContext, button, checkbox, copyToClipboard, labelled, select, slider, topicChip } from "./common";
import { PROFILE_FIELDS, ProfileModal } from "./ProfileModal";
import type { Tab, UpdateReason } from "./ResearchView";
import { assignViewState, pickViewState } from "./viewState";

/** Columns of the comparison table (short codes), in this order where the reference has values. */

interface Neighbor {
	paper: Paper;
	sim: number;
}

/** Nearest papers to the planned paper (or any corpus paper), coverage table and uncovered combinations. */
export class NeighborsTab implements Tab {
	private el!: HTMLElement;
	private k: number;
	private onlyFiltered = false;
	private triples = true;

	constructor(private ctx: ViewContext) {
		this.k = ctx.plugin.settings.neighborsK;
	}

	mount(el: HTMLElement) {
		this.el = el;
	}

	getViewState(): Record<string, unknown> {
		return { ...pickViewState(this, ["k", "onlyFiltered", "triples"] as never[]), reference: this.ctx.store.reference };
	}

	setViewState(state: Record<string, unknown>) {
		assignViewState(this, ["k", "onlyFiltered", "triples"] as never[], state);
		const ref = state.reference;
		if (typeof ref === "string" && (ref === PLANNED_KEY || this.ctx.data().corpus.byKey.has(ref))) this.ctx.store.reference = ref;
		this.render();
	}

	destroy() {}

	update(reason: UpdateReason) {
		if (reason === "selection") {
			this.el.querySelectorAll(".tf-nb-row").forEach((r) => r.toggleClass("is-selected", (r as HTMLElement).dataset.key === this.ctx.store.selected));
			return;
		}
		if (reason === "filter" && !this.onlyFiltered) return;
		this.render();
	}

	/** Profile of the reference as canonical field → usable values. */
	private referenceProfile(): { label: string; profile: Record<string, string[]>; paper: Paper | null } {
		const state = this.ctx.data();
		const ref = this.ctx.store.reference;
		if (ref === PLANNED_KEY) {
			const prof = normalizeProfile(state.config.planned_paper);
			delete prof.topic;
			return { label: state.config.planned_paper.label, profile: prof, paper: null };
		}
		const p = state.corpus.byKey.get(ref);
		if (!p) return { label: ref, profile: {}, paper: null };
		const profile: Record<string, string[]> = {};
		for (const short of profileFields()) {
			const id = resolveField(short) as string;
			const vals = (p.values[id] ?? []).filter((v) => v !== OTHER && isInformative(v));
			if (vals.length) profile[id] = vals;
		}
		return { label: `${p.shortName} (${p.key})`, profile, paper: p };
	}

	private neighbors(): Neighbor[] {
		const sim = this.ctx.similarity();
		const ref = this.ctx.store.reference;
		const i = ref === PLANNED_KEY ? 0 : sim.matrix.index.get(ref);
		if (i === undefined) return [];
		const corpus = this.ctx.data().corpus;
		const allowedKeys = this.onlyFiltered ? new Set(this.ctx.filtered().map((p) => p.key)) : null;
		const allowed = (j: number) => {
			const key = sim.matrix.items[j].key;
			if (key === PLANNED_KEY) return false;
			const p = corpus.byKey.get(key);
			return !!p && p.included && (!allowedKeys || allowedKeys.has(key));
		};
		return sim.matrix
			.neighbors(i, this.k, 0, allowed)
			.map((x) => ({ paper: corpus.byKey.get(sim.matrix.items[x.index].key) as Paper, sim: x.sim }));
	}

	private render() {
		const { ctx } = this;
		const state = ctx.data();
		const scroll = this.el.scrollTop;
		this.el.empty();
		const bar = this.el.createDiv({ cls: "tf-toolbar" });
		const options = [
			{ value: PLANNED_KEY, label: `★ ${state.config.planned_paper.label}` },
			...[...state.corpus.papers]
				.filter((p) => p.included)
				.sort((a, b) => a.shortName.localeCompare(b.shortName))
				.map((p) => ({ value: p.key, label: `${p.shortName} · ${p.key}`, group: "Corpus" })),
		];
		select(labelled(bar, "Reference"), options, ctx.store.reference, (v) => ctx.store.setReference(v), "tf-select-wide");
		if (ctx.store.reference === PLANNED_KEY) {
			button(bar, "Edit profile", () => {
				new ProfileModal(ctx.app, state, async (planned) => {
					await ctx.plugin.data.saveConfig({ ...state.config, planned_paper: planned });
				}).open();
			});
		}
		slider(bar, "k", 5, 50, 1, this.k, (v) => {
			this.k = v;
			this.render();
		});
		checkbox(bar, "Only papers in filter", this.onlyFiltered, (v) => {
			this.onlyFiltered = v;
			this.render();
		});

		const ref = this.referenceProfile();
		const nb = this.neighbors();
		const cols = profileFields().map((s) => resolveField(s) as string).filter((id) => (ref.profile[id] ?? []).length > 0);

		const sec = this.el.createDiv({ cls: "tf-section" });
		const h = sec.createDiv({ cls: "tf-section-head" });
		h.createEl("h4", { text: `${nb.length} nearest papers to ${ref.label}` });
		button(h, "Copy as Markdown", () => void this.copyTable(ref.label, cols, ref.profile, nb));
		button(h, "As selection", () => ctx.store.setScope({ label: `Neighbors of ${ref.label}`, keys: nb.map((n) => n.paper.key) }));
		sec.createDiv({
			cls: "tf-muted tf-small",
			text: `Weighted Jaccard similarity over ${ctx.similarity().fields.map((f) => `${FIELD_BY_ID.get(f.field)?.short ?? f.field} ${f.weight}`).join(", ")} (weights in the configuration). ✓ covers · ◐ partly · ✗ not.`,
		});

		const wrap = sec.createDiv({ cls: "tf-table-wrap" });
		const table = wrap.createEl("table", { cls: "tf-nb-table" });
		const hr = table.createEl("thead").createEl("tr");
		for (const t of ["#", "Paper", "Sim."]) hr.createEl("th", { text: t });
		for (const c of cols) hr.createEl("th", { text: FIELD_BY_ID.get(c)?.short ?? c }).setAttr("title", FIELD_BY_ID.get(c)?.label ?? c);
		const body = table.createEl("tbody");
		const refRow = body.createEl("tr", { cls: "tf-nb-ref" });
		refRow.createEl("td", { text: "★" });
		refRow.createEl("td", { text: ref.label });
		refRow.createEl("td", { text: "" });
		for (const c of cols) {
			const td = refRow.createEl("td", { cls: "tf-nb-refcell", text: (ref.profile[c] ?? []).map((v) => ctx.label(c, v)).join(", ") });
			td.setAttr("title", (ref.profile[c] ?? []).join("\n"));
		}
		nb.forEach((n, i) => {
			const tr = body.createEl("tr", { cls: "tf-nb-row" });
			tr.dataset.key = n.paper.key;
			if (ctx.store.selected === n.paper.key) tr.addClass("is-selected");
			tr.createEl("td", { text: String(i + 1) });
			const name = tr.createEl("td", { cls: "tf-nb-name" });
			topicChip(name, n.paper);
			name.createSpan({ text: ` ${n.paper.shortName} ` });
			name.createSpan({ cls: "tf-paper-key", text: n.paper.key });
			tr.createEl("td", { text: n.sim.toFixed(2) });
			for (const c of cols) {
				const cov = coverage(ref.profile[c] ?? [], n.paper.values[c] ?? []);
				const td = tr.createEl("td", { cls: `tf-cov is-${cov ?? "na"}`, text: cov ? COVERAGE_SYMBOL[cov] : "" });
				const have = (n.paper.raw[c] ?? []).join("\n") || "not extracted";
				setTooltip(td, `${FIELD_BY_ID.get(c)?.label ?? c}\n${have}`, { placement: "top" });
			}
			tr.addEventListener("click", (ev) => {
				if ((ev.ctrlKey || ev.metaKey) && n.paper.note) ctx.openNote(n.paper, true);
				else ctx.store.select(n.paper.key);
			});
			tr.addEventListener("mouseover", (ev) => ctx.hoverNote(ev, tr, n.paper));
		});

		this.renderUncovered(ref.profile, ref.label);
		this.el.scrollTop = scroll;
	}

	private renderUncovered(profile: Record<string, string[]>, label: string) {
		const { ctx } = this;
		const papers = ctx.data().corpus.papers.filter((p) => p.included);
		const sec = this.el.createDiv({ cls: "tf-section" });
		const h = sec.createDiv({ cls: "tf-section-head" });
		h.createEl("h4", { text: "What no neighbour covers" });
		checkbox(h, "Triples", this.triples, (v) => {
			this.triples = v;
			this.render();
		});
		sec.createDiv({
			cls: "tf-muted tf-small",
			text: `Feature combinations of ${label} that occur together in none of the ${papers.length} included papers. Frequent single values that never co-occur come first.`,
		});
		const vals = profileValues(profile, papers);
		const res = uncoveredCombinations(vals, papers, this.triples);
		const name = (v: { field: string; value: string; count: number }) =>
			`${FIELD_BY_ID.get(v.field)?.short ?? v.field} ${ctx.label(v.field, v.value)} (${v.count})`;
		if (res.absent.length) {
			const p = sec.createDiv({ cls: "tf-uncovered-absent" });
			p.createEl("strong", { text: "Not in the corpus at all: " });
			p.appendText(res.absent.map(name).join(" · "));
		}
		const list = (title: string, items: ZeroCombination[], max: number) => {
			if (items.length === 0) {
				sec.createDiv({ cls: "tf-muted", text: `${title}: none.` });
				return;
			}
			sec.createEl("h5", { text: `${title} (${items.length})` });
			const ol = sec.createEl("ol", { cls: "tf-uncovered" });
			for (const it of items.slice(0, max)) {
				const li = ol.createEl("li");
				li.setText(it.values.map(name).join("  ×  "));
				li.addEventListener("click", () => {
					// show what exists one level up: papers with all but the rarest value
					const sorted = [...it.values].sort((a, b) => b.count - a.count);
					const keep = sorted.slice(0, sorted.length - 1);
					const keys = papers.filter((p) => keep.every((v) => p.match[v.field]?.has(v.value))).map((p) => p.key);
					ctx.store.setScope({ label: `${keep.map(name).join(" × ")} (without ${name(sorted[sorted.length - 1])})`, keys });
				});
			}
			if (items.length > max) sec.createDiv({ cls: "tf-muted tf-small", text: `… ${items.length - max} more` });
		};
		list("Pairs without a shared paper", res.pairs, 40);
		if (this.triples) list("Triples (all pairs covered, the triple empty)", res.triples, 20);
		sec.createDiv({ cls: "tf-muted tf-small", text: "Select a row to use papers with the more frequent values as selection." });
	}

	private async copyTable(label: string, cols: string[], profile: Record<string, string[]>, nb: Neighbor[]) {
		const header = ["Key", "Paper", "Sim.", ...cols.map((c) => FIELD_BY_ID.get(c)?.short ?? c)];
		const rows = nb.map((n) => [
			`\`${n.paper.key}\``,
			n.paper.shortName,
			n.sim.toFixed(2),
			...cols.map((c) => {
				const cov = coverage(profile[c] ?? [], n.paper.values[c] ?? []);
				return cov ? COVERAGE_SYMBOL[cov] : "";
			}),
		]);
		rows.unshift(["**Reference**", `**${label}**`, "", ...cols.map((c) => (profile[c] ?? []).join(", "))]);
		await copyToClipboard(tableToMarkdown(header, rows));
		new Notice("Comparison table copied");
	}
}

export { PROFILE_FIELDS };
