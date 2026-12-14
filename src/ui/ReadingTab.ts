import { Notice } from "obsidian";
import { evaluateGaps } from "../analysis/gaps";
import { ReadingState, STATE_LABELS, Suggestion, countStates, readingState, suggestReading } from "../analysis/reading";
import { PLANNED_KEY } from "../data/store";
import type { Paper } from "../types";
import { ViewContext, button, checkbox, copyToClipboard, labelled, paperLine, readingConfig, slider, topicChip } from "./common";
import type { Tab, UpdateReason } from "./ResearchView";

const STATES: ReadingState[] = ["done", "active", "open", "skip"];

/** Reading progress (Reading List+ status) and a ranked list of what to read next. */
export class ReadingTab implements Tab {
	private el!: HTMLElement;
	private useFilter = true;
	private limit = 25;

	constructor(private ctx: ViewContext) {}

	mount(el: HTMLElement) {
		this.el = el;
	}

	destroy() {}

	update(reason: UpdateReason) {
		if (reason === "selection") return;
		if (reason === "filter" && !this.useFilter) return;
		this.render();
	}

	private cfg() {
		return readingConfig(this.ctx.plugin.settings);
	}

	private render() {
		const { ctx } = this;
		const state = ctx.data();
		const scroll = this.el.scrollTop;
		this.el.empty();
		const all = state.corpus.papers.filter((p) => p.included);
		const papers = this.useFilter ? ctx.filtered().filter((p) => p.included) : all;
		const cfg = this.cfg();

		const bar = this.el.createDiv({ cls: "tf-toolbar" });
		checkbox(bar, "Apply global filter", this.useFilter, (v) => {
			this.useFilter = v;
			this.render();
		});
		slider(bar, "Suggestions", 5, 60, 5, this.limit, (v) => {
			this.limit = v;
			this.render();
		});
		const ref = ctx.store.reference;
		const refName = ref === PLANNED_KEY ? state.config.planned_paper.label : state.corpus.byKey.get(ref)?.shortName ?? ref;
		const refBox = labelled(bar, "Reference");
		refBox.createSpan({ text: refName });
		button(refBox, "change", () => ctx.switchTab("neighbors"), "tf-link");

		const withStatus = all.filter((p) => p.readStatus).length;
		if (withStatus < all.length * 0.1) {
			this.el.createDiv({
				cls: "tf-note",
				text:
					`Only ${withStatus} of ${all.length} papers have a reading status. The status comes from Zotero (Reading List+, Extra field "${ctx.plugin.settings.readStatusField}") ` +
					"and reaches the note frontmatter through ZotFlow (see README, section Reading status). Papers without a status count as unread.",
			});
		}

		this.renderProgress(papers);
		this.renderTopics(papers);

		const cols = this.el.createDiv({ cls: "tf-read-cols" });
		this.renderSuggestions(cols.createDiv({ cls: "tf-read-col tf-read-main" }), papers);
		const side = cols.createDiv({ cls: "tf-read-col" });
		const active = papers.filter((p) => readingState(p, cfg) === "active").sort((a, b) => (b.readStatusDate ?? "").localeCompare(a.readStatusDate ?? ""));
		this.list(side, `In progress (${active.length})`, active, (p) => p.readStatus ?? "");
		const done = papers
			.filter((p) => readingState(p, cfg) === "done")
			.sort((a, b) => (b.readStatusDate ?? "").localeCompare(a.readStatusDate ?? ""))
			.slice(0, 15);
		this.list(side, "Recently read", done, (p) => p.readStatusDate?.slice(0, 10) ?? "");
		this.el.scrollTop = scroll;
	}

	private renderProgress(papers: Paper[]) {
		const c = countStates(papers, this.cfg());
		const sec = this.el.createDiv({ cls: "tf-section" });
		const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
		sec.createEl("h4", { text: `${c.done} of ${c.total} read (${pct} %)` });
		const barEl = sec.createDiv({ cls: "tf-progress" });
		for (const s of STATES) {
			if (!c[s]) continue;
			const seg = barEl.createDiv({ cls: `tf-progress-seg is-${s}` });
			seg.style.flexGrow = String(c[s]);
			seg.setAttr("title", `${STATE_LABELS[s]}: ${c[s]}`);
			seg.addEventListener("click", () => this.scopeState(papers, s));
		}
		const legend = sec.createDiv({ cls: "tf-progress-legend" });
		for (const s of STATES) {
			const item = legend.createSpan({ cls: "tf-progress-item" });
			item.createSpan({ cls: `tf-swatch tf-progress-seg is-${s}` });
			item.appendText(` ${STATE_LABELS[s]} ${c[s]}`);
			item.addEventListener("click", () => this.scopeState(papers, s));
		}
	}

	private scopeState(papers: Paper[], s: ReadingState) {
		const cfg = this.cfg();
		this.ctx.store.setScope({ label: `Reading status: ${STATE_LABELS[s]}`, keys: papers.filter((p) => readingState(p, cfg) === s).map((p) => p.key) });
	}

	private renderTopics(papers: Paper[]) {
		const cfg = this.cfg();
		const sec = this.el.createDiv({ cls: "tf-section" });
		sec.createEl("h5", { text: "Progress by topic" });
		const table = sec.createEl("table", { cls: "tf-read-topics" });
		const topics = this.ctx.data().corpus.order.topic ?? [];
		for (const t of topics) {
			const ps = papers.filter((p) => p.topic === t);
			if (!ps.length) continue;
			const c = countStates(ps, cfg);
			const tr = table.createEl("tr");
			const th = tr.createEl("th");
			topicChip(th, ps[0]);
			th.appendText(` ${t.replace(/^[A-Z]\d+\s*/, "")}`);
			const td = tr.createEl("td", { cls: "tf-read-topic-bar" });
			const b = td.createDiv({ cls: "tf-progress tf-progress-small" });
			for (const s of STATES) {
				if (!c[s]) continue;
				const seg = b.createDiv({ cls: `tf-progress-seg is-${s}` });
				seg.style.flexGrow = String(c[s]);
			}
			tr.createEl("td", { cls: "tf-n", text: `${c.done}/${c.total}` });
			tr.addEventListener("click", () =>
				this.ctx.store.setScope({ label: `${t}: unread`, keys: ps.filter((p) => readingState(p, cfg) === "open").map((p) => p.key) })
			);
		}
	}

	private suggestions(papers: Paper[]): Suggestion[] {
		const { ctx } = this;
		const state = ctx.data();
		const sim = ctx.similarity();
		const ref = ctx.store.reference;
		const ri = ref === PLANNED_KEY ? 0 : sim.matrix.index.get(ref);
		const simOf = (k: string) => {
			const j = sim.matrix.index.get(k);
			return ri === undefined || j === undefined || k === ref ? 0 : sim.matrix.get(ri, j);
		};
		const included = state.corpus.papers.filter((p) => p.included);
		const gapMap = new Map<string, Set<string>>();
		for (const r of evaluateGaps(state.config.gaps, included, state.config.groups, state.corpus.byKey)) {
			const id = r.gap.id.replace(/-.*$/, "");
			for (const p of [...r.hits, ...(r.context ?? []), ...r.listed]) {
				const s = gapMap.get(p.key) ?? new Set<string>();
				s.add(id);
				gapMap.set(p.key, s);
			}
		}
		return suggestReading(papers, this.cfg(), simOf, (k) => [...(gapMap.get(k) ?? [])], state.citations?.inCorpusCitations ?? null, this.limit);
	}

	private renderSuggestions(parent: HTMLElement, papers: Paper[]) {
		const { ctx } = this;
		const list = this.suggestions(papers);
		const head = parent.createDiv({ cls: "tf-section-head" });
		head.createEl("h4", { text: "Read next" });
		button(head, "Copy as Markdown", () => void this.copy(list));
		button(head, "As selection", () => ctx.store.setScope({ label: "Reading suggestions", keys: list.map((s) => s.paper.key) }));
		parent.createDiv({
			cls: "tf-muted tf-small",
			text: "Unread papers, weighted by similarity to the reference (55 %), role in the gap cards (30 %) and citations within the corpus (15 %, if citations.json exists).",
		});
		const ol = parent.createEl("ol", { cls: "tf-suggest" });
		for (const s of list) {
			const li = ol.createEl("li");
			const line = paperLine(ctx, li, s.paper);
			const score = line.createDiv({ cls: "tf-score" });
			score.createDiv({ cls: "tf-score-fill" }).style.width = `${Math.round(s.score * 100)}%`;
			li.createDiv({ cls: "tf-reasons", text: s.reasons.join(" · ") });
		}
		if (list.length === 0) parent.createDiv({ cls: "tf-empty", text: "No unread papers in the filter." });
	}

	private list(parent: HTMLElement, title: string, papers: Paper[], extra: (p: Paper) => string) {
		parent.createEl("h5", { text: title });
		if (papers.length === 0) {
			parent.createDiv({ cls: "tf-muted tf-small", text: "–" });
			return;
		}
		const box = parent.createDiv({ cls: "tf-paper-list" });
		for (const p of papers) paperLine(this.ctx, box, p, extra(p));
	}

	private async copy(list: Suggestion[]) {
		const md = list.map((s) => `- [ ] ${s.paper.note ? `[[${s.paper.note.path.replace(/\.md$/, "")}|${s.paper.shortName}]]` : s.paper.shortName} (\`${s.paper.key}\`): ${s.reasons.join("; ")}`).join("\n") + "\n";
		await copyToClipboard(md);
		new Notice("Reading list copied");
	}
}
