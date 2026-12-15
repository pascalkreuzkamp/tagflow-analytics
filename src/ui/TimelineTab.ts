import { Notice, setTooltip } from "obsidian";
import { bucketLabel, timeline } from "../analysis/timeline";
import { FIELDS } from "../data/fields";
import { orderedValues } from "../data/store";
import { ViewContext, button, checkbox, copyToClipboard, fieldLabel, labelled, select, setTopicIdx } from "./common";
import { blockSource, filterForBlock } from "./CodeBlock";
import { assignViewState, pickViewState } from "./viewState";
import type { Tab, UpdateReason } from "./ResearchView";

const SVG = "http://www.w3.org/2000/svg";
const MAX_SERIES = 12;

/** Stacked bars per month (or year), split by a dimension; the global filter applies. */
export class TimelineTab implements Tab {
	private el!: HTMLElement;
	private field = "topic";
	private granularity: "month" | "year" = "month";
	private fromYear = 2025;
	private recentMonths = 3;
	private hideSmall = true;

	constructor(private ctx: ViewContext) {}

	mount(el: HTMLElement) {
		this.el = el;
	}

	private static readonly VIEW_KEYS = ["field", "granularity", "fromYear", "hideSmall"] as const;

	getViewState(): Record<string, unknown> {
		return pickViewState(this, [...TimelineTab.VIEW_KEYS] as never[]);
	}

	setViewState(state: Record<string, unknown>) {
		assignViewState(this, [...TimelineTab.VIEW_KEYS] as never[], state);
		this.render();
	}

	destroy() {}

	update(reason: UpdateReason) {
		if (reason === "selection" || reason === "reference") return;
		this.render();
	}

	private render() {
		const { ctx } = this;
		const corpus = ctx.data().corpus;
		this.el.empty();
		const bar = this.el.createDiv({ cls: "tf-toolbar" });
		const dims = FIELDS.filter((f) => f.matrix && f.id !== "year").map((f) => ({ value: f.id, label: fieldLabel(f.id) }));
		select(labelled(bar, "Split by"), dims, this.field, (v) => {
			this.field = v;
			this.render();
		});
		select(
			labelled(bar, "Grain"),
			[
				{ value: "month", label: "Month" },
				{ value: "year", label: "Year" },
			],
			this.granularity,
			(v) => {
				this.granularity = v as "month" | "year";
				this.render();
			}
		);
		const years = [...new Set(corpus.papers.map((p) => p.year).filter((y): y is number => y !== null))].sort();
		select(
			labelled(bar, "From"),
			years.map((y) => ({ value: String(y), label: String(y) })),
			String(this.fromYear),
			(v) => {
				this.fromYear = Number(v);
				this.render();
			}
		);
		checkbox(bar, `only the ${MAX_SERIES} most frequent values`, this.hideSmall, (v) => {
			this.hideSmall = v;
			this.render();
		});
		button(bar, "Copy code block", () => {
			const { plugin, store } = ctx;
			const block = blockSource(plugin, {
				view: "timeline",
				by: this.field,
				grain: this.granularity,
				from: this.fromYear,
				...filterForBlock(plugin, store.filter),
			});
			void copyToClipboard(block).then(() => new Notice(store.scope ? "Code block copied (without the selection)" : "Code block copied"));
		});
		this.el.createDiv({
			cls: "tf-note",
			text:
				"Date from the paper note (otherwise the year, bar \"n.m.\" for no month). Preprint dates often give the first arXiv version and can be imprecise.",
		});

		const papers = ctx.filtered();
		let order = orderedValues(papers, this.field, corpus.order[this.field]);
		const freq = new Map<string, number>();
		for (const p of papers) for (const v of p.values[this.field] ?? []) freq.set(v, (freq.get(v) ?? 0) + 1);
		if (this.hideSmall && order.length > MAX_SERIES) {
			const top = new Set([...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_SERIES).map(([v]) => v));
			order = order.filter((v) => top.has(v));
		}
		const t = timeline(papers, this.field, order, this.granularity, this.fromYear);
		const older = papers.filter((p) => p.year !== null && p.year < this.fromYear).length;
		this.el.createDiv({
			cls: "tf-muted tf-small",
			text: `${papers.length} papers in filter · ${older} before ${this.fromYear} hidden · ${t.undated} undated · ${t.yearOnly} year only`,
		});
		if (t.buckets.length === 0) {
			this.el.createDiv({ cls: "tf-empty", text: "No dated papers in the filter." });
			return;
		}
		this.renderChart(t);
		this.renderRecent(t);
	}

	private seriesClass(i: number, value: string): { cls: string; topic?: string } {
		if (this.field === "topic") return { cls: "tf-bar-topic", topic: value };
		return { cls: `tf-bar-cat tf-cat-${i % 12}` };
	}

	private renderChart(t: ReturnType<typeof timeline>) {
		const { ctx } = this;
		const max = Math.max(1, ...t.totals);
		const bw = this.granularity === "month" ? 26 : 60;
		const gap = 6;
		const h = 220;
		const left = 30;
		const bottom = 34;
		const width = left + t.buckets.length * (bw + gap) + 10;
		const wrap = this.el.createDiv({ cls: "tf-chart-wrap" });
		const svg = document.createElementNS(SVG, "svg");
		svg.setAttribute("width", String(width));
		svg.setAttribute("height", String(h + bottom + 10));
		svg.classList.add("tf-chart");
		wrap.appendChild(svg);
		const el = (name: string, attrs: Record<string, string | number>, parent: Element = svg) => {
			const e = document.createElementNS(SVG, name);
			for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
			parent.appendChild(e);
			return e;
		};
		const y = (v: number) => 10 + h - (v / max) * h;
		for (const v of [0, Math.ceil(max / 2), max]) {
			el("line", { x1: left - 4, x2: width, y1: y(v), y2: y(v), class: "tf-grid" });
			el("text", { x: left - 6, y: y(v) + 4, class: "tf-axis", "text-anchor": "end" }).textContent = String(v);
		}
		t.buckets.forEach((b, bi) => {
			const x = left + bi * (bw + gap);
			let acc = 0;
			t.series.forEach((s, si) => {
				const n = t.counts[si][bi];
				if (!n) return;
				const { cls, topic } = this.seriesClass(si, s);
				const r = el("rect", { x, y: y(acc + n), width: bw, height: Math.max(0.5, y(acc) - y(acc + n)), class: cls });
				if (topic) setTopicIdx(r, ctx.data().corpus.order.topic ?? [], topic);
				setTooltip(r as unknown as HTMLElement, `${bucketLabel(b)} · ${ctx.label(this.field, s)}: ${n}`);
				r.addEventListener("click", () => {
					const keys = ctx
						.filtered()
						.filter((p) => (this.granularity === "year" ? String(p.year) === b : (p.month ?? `${p.year}-xx`) === b) && p.values[this.field]?.includes(s))
						.map((p) => p.key);
					ctx.store.setScope({ label: `${bucketLabel(b)} · ${ctx.label(this.field, s)}`, keys });
				});
				acc += n;
			});
			if (t.totals[bi]) el("text", { x: x + bw / 2, y: y(t.totals[bi]) - 3, class: "tf-axis", "text-anchor": "middle" }).textContent = String(t.totals[bi]);
			const label = el("text", { x: x + bw / 2, y: 10 + h + 14, class: "tf-axis", "text-anchor": "middle" });
			label.textContent = bucketLabel(b);
			if (this.granularity === "month") label.setAttribute("transform", `rotate(-40 ${x + bw / 2} ${10 + h + 14})`);
		});

		const legend = this.el.createDiv({ cls: "tf-chart-legend" });
		t.series.forEach((s, si) => {
			const row = legend.createDiv({ cls: "tf-legend-row" });
			const { cls, topic } = this.seriesClass(si, s);
			const sw = row.createSpan({ cls: `tf-swatch ${cls.replace("tf-bar", "tf-swatch-bar")}` });
			if (topic) setTopicIdx(sw, ctx.data().corpus.order.topic ?? [], topic);
			row.createSpan({ text: ctx.label(this.field, s) });
		});
	}

	/** Small table: which values are filling up right now. */
	private renderRecent(t: ReturnType<typeof timeline>) {
		if (this.granularity !== "month") return;
		const months = t.buckets.filter((b) => /^\d{4}-\d{2}$/.test(b));
		if (months.length === 0) return;
		const recent = new Set(months.slice(-this.recentMonths));
		const since = bucketLabel(months[Math.max(0, months.length - this.recentMonths)]);
		const sec = this.el.createDiv({ cls: "tf-section" });
		sec.createEl("h5", { text: `Momentum: papers since ${since} (last ${this.recentMonths} dated months)` });
		const table = sec.createEl("table", { cls: "tf-kv tf-recent" });
		const hr = table.createEl("tr");
		for (const h of ["Value", `since ${since}`, "total", "share new"]) hr.createEl("th", { text: h });
		const rows = t.series.map((s, si) => {
			const total = t.counts[si].reduce((a, b) => a + b, 0);
			const fresh = t.buckets.reduce((a, b, bi) => a + (recent.has(b) ? t.counts[si][bi] : 0), 0);
			return { s, total, fresh };
		});
		rows.sort((a, b) => b.fresh - a.fresh || b.total - a.total);
		for (const r of rows) {
			const tr = table.createEl("tr");
			tr.createEl("td", { text: this.ctx.label(this.field, r.s) });
			tr.createEl("td", { text: String(r.fresh) });
			tr.createEl("td", { text: String(r.total) });
			tr.createEl("td", { text: r.total ? `${Math.round((r.fresh / r.total) * 100)} %` : "–" });
		}
	}
}
