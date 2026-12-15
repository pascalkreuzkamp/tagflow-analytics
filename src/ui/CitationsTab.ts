import { Notice } from "obsidian";
import { Candidate, Work, snowballCandidates } from "../citations/model";
import type { Paper } from "../types";
import { AddPaperModal } from "./AddPaperModal";
import { ViewContext, button, checkbox, labelled, select, slider } from "./common";
import type { Tab, UpdateReason } from "./ResearchView";

const MAX_ROWS = 200;

/** Link to a work: DOI, arXiv or Semantic Scholar page. */
export function workUrl(w: Work): string {
	if (w.doi && !w.doi.startsWith("10.48550/arxiv.")) return `https://doi.org/${w.doi}`;
	if (w.arxiv) return `https://arxiv.org/abs/${w.arxiv}`;
	if (w.s2) return `https://www.semanticscholar.org/paper/${w.s2}`;
	if (w.oa) return `https://openalex.org/${w.oa}`;
	return "";
}

/** Title, year and authors of a work, with a link. */
export function renderWork(parent: HTMLElement, w: Work) {
	const url = workUrl(w);
	const t = parent.createEl(url ? "a" : "span", { cls: "tf-work-title", text: w.title || "(no title)" });
	if (url) {
		t.setAttr("href", url);
		t.setAttr("target", "_blank");
	}
	const meta = [w.authors, w.year, w.venue].filter(Boolean).join(" · ");
	if (meta) parent.createSpan({ cls: "tf-muted tf-small", text: ` ${meta}` });
}

/** Fetch citation data and list snowballing candidates outside the library. */
export class CitationsTab implements Tab {
	private el!: HTMLElement;
	private direction: "backward" | "forward" = "backward";
	private minCount = 2;
	private useFilter = false;
	private showIgnored = false;
	private running: { cancel: boolean } | null = null;
	private progress = "";

	constructor(private ctx: ViewContext) {}

	mount(el: HTMLElement) {
		this.el = el;
	}

	destroy() {
		if (this.running) this.running.cancel = true;
	}

	update(reason: UpdateReason) {
		if (reason === "selection" || reason === "reference") return;
		if (reason === "filter" && !this.useFilter) return;
		this.render();
	}

	private render() {
		const { ctx } = this;
		const state = ctx.data();
		const settings = ctx.plugin.settings;
		const scroll = this.el.scrollTop;
		this.el.empty();
		const cit = state.citations;
		const store = state.citationFile?.store ?? null;
		const included = state.corpus.papers.filter((p) => p.included);

		const head = this.el.createDiv({ cls: "tf-toolbar" });
		const fetched = store ? included.filter((p) => store.papers[p.key]).length : 0;
		head.createSpan({
			cls: "tf-muted",
			text: store
				? `Citation data for ${fetched} of ${included.length} papers${state.citationFile?.generated ? ` · updated ${state.citationFile.generated.slice(0, 10)}` : ""}`
				: state.citationFile?.legacyEdges
					? `Old citations.json (edges only, ${cit?.edges.length ?? 0}). Fetch to get reference lists and candidates.`
					: "No citation data yet.",
		});
		if (this.running) {
			head.createSpan({ cls: "tf-small", text: this.progress });
			button(head, "Stop", () => {
				if (this.running) this.running.cancel = true;
			});
		} else if (settings.allowNetwork) {
			if (fetched < included.length) button(head, `Fetch missing (${included.length - fetched})`, () => void this.fetch("missing"), "mod-cta");
			button(head, "Refresh all", () => void this.fetch("all"));
		}
		button(head, "Add paper by DOI …", () => new AddPaperModal(ctx.app, ctx.plugin.data).open());

		if (!settings.allowNetwork) {
			this.el.createDiv({
				cls: "tf-note",
				text: "Fetching citations needs network access (Settings → Zotero and network). TagFlow then asks Semantic Scholar and OpenAlex for the reference lists of the included papers, using their DOI, arXiv id or title.",
			});
		}
		if (!cit || !store) {
			this.el.scrollTop = scroll;
			return;
		}

		const bar = this.el.createDiv({ cls: "tf-toolbar" });
		select(
			labelled(bar, "Candidates"),
			[
				{ value: "backward", label: "cited by the corpus (backward)" },
				{ value: "forward", label: "citing the corpus (forward)" },
			],
			this.direction,
			(v) => {
				this.direction = v as "backward" | "forward";
				this.render();
			}
		);
		slider(bar, "Min. links", 1, 10, 1, this.minCount, (v) => {
			this.minCount = v;
			this.render();
		});
		checkbox(bar, "Apply global filter", this.useFilter, (v) => {
			this.useFilter = v;
			this.render();
		});
		checkbox(bar, "Show ignored", this.showIgnored, (v) => {
			this.showIgnored = v;
			this.render();
		});

		const base = new Set((this.useFilter ? ctx.filteredNoScope() : included).filter((p) => p.included).map((p) => p.key));
		const all = snowballCandidates(cit, base, this.direction, new Set(store.ignored), ctx.plugin.data.addedWorks);
		const shown = all.filter((c) => c.keys.length >= this.minCount && (this.showIgnored || !c.ignored));
		this.el.createDiv({
			cls: "tf-muted tf-small",
			text:
				`${shown.length} of ${all.length} works outside your library ` +
				(this.direction === "backward" ? `are cited by at least ${this.minCount} corpus papers.` : `cite at least ${this.minCount} corpus papers.`) +
				(shown.length > MAX_ROWS ? ` Showing the first ${MAX_ROWS}.` : ""),
		});
		if (!shown.length) {
			this.el.scrollTop = scroll;
			return;
		}
		const table = this.el.createDiv({ cls: "tf-table-wrap" }).createEl("table", { cls: "tf-cand-table" });
		const hr = table.createEl("thead").createEl("tr");
		for (const h of ["n", "Work", this.direction === "backward" ? "Cited by" : "Cites", ""]) hr.createEl("th", { text: h });
		const body = table.createEl("tbody");
		for (const c of shown.slice(0, MAX_ROWS)) this.row(body, c);
		this.el.scrollTop = scroll;
	}

	private row(body: HTMLElement, c: Candidate) {
		const { ctx } = this;
		const byKey = ctx.data().corpus.byKey;
		const tr = body.createEl("tr", { cls: c.ignored ? "is-ignored" : "" });
		tr.createEl("td", { cls: "tf-n", text: String(c.keys.length) });
		renderWork(tr.createEl("td"), c.work);
		const papers = c.keys.map((k) => byKey.get(k)).filter((p): p is Paper => !!p);
		const td = tr.createEl("td", { cls: "tf-small" });
		const names = td.createEl("a", { cls: "tf-link", text: papers.slice(0, 3).map((p) => p.shortName).join(", ") + (papers.length > 3 ? ` +${papers.length - 3}` : "") });
		names.addEventListener("click", () => ctx.store.setScope({ label: `${this.direction === "backward" ? "Cite" : "Cited by"}: ${c.work.title.slice(0, 40)}`, keys: c.keys }));
		const act = tr.createEl("td", { cls: "tf-nowrap" });
		button(act, "Add", () => void this.add(c.work));
		button(act, c.ignored ? "Restore" : "Ignore", () => void ctx.plugin.data.setIgnored(c.id, !c.ignored), "tf-link");
	}

	private async add(w: Work) {
		try {
			new Notice(`TagFlow: ${await this.ctx.plugin.data.addPaper(w)}`);
		} catch (e) {
			new Notice(`TagFlow: ${e instanceof Error ? e.message : String(e)}`, 8000);
		}
	}

	private async fetch(mode: "missing" | "all") {
		const run = { cancel: false };
		this.running = run;
		this.progress = "Starting …";
		this.render();
		try {
			const msg = await this.ctx.plugin.data.fetchCitationData(
				mode,
				(m) => {
					this.progress = m;
					const el = this.el.querySelector(".tf-toolbar .tf-small");
					if (el) el.textContent = m;
				},
				() => run.cancel
			);
			new Notice(`TagFlow: ${msg}`, 8000);
		} catch (e) {
			new Notice(`TagFlow: ${e instanceof Error ? e.message : String(e)}`, 10000);
		} finally {
			this.running = null;
			this.render();
		}
	}
}
