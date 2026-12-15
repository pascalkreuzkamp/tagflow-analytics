import { MarkdownRenderChild, MarkdownRenderer, parseYaml, setTooltip } from "obsidian";
import type TagFlowPlugin from "../../main";
import { MatrixMode, MatrixResult, cellClass, formatCell, intensity } from "../analysis/matrix";
import { fieldLabel } from "../data/fields";
import { BlockOutput, renderBlock } from "../report/render";
import { BlockSpec, BlockView, blockObject, parseBlockSpec } from "../report/spec";
import type { FilterState } from "../types";
import { TabId, valueLabel } from "./common";
import { PLANNED_KEY } from "../data/store";

export const BLOCK_LANGUAGE = "tagflow";
const MAX_TITLES = 12;

/** ```tagflow code block: a live view of the active project inside any note. */
export class TagflowBlock extends MarkdownRenderChild {
	private renders = 0;

	constructor(
		containerEl: HTMLElement,
		private plugin: TagFlowPlugin,
		private source: string,
		private sourcePath: string
	) {
		super(containerEl);
	}

	onload() {
		this.containerEl.addClass("tagflow-research", "tf-block");
		this.register(this.plugin.data.subscribe(() => this.render()));
		if (this.plugin.data.state) this.render();
		else {
			this.message("Loading TagFlow data …");
			void this.plugin.data.ensureLoaded().then((s) => {
				if (!s) this.message("TagFlow Research has no project data. Open TagFlow Research to see why.", true);
				else if (this.renders === 0) this.render();
			});
		}
	}

	private message(text: string, warn = false) {
		this.containerEl.empty();
		this.containerEl.createDiv({ cls: warn ? "tf-block-warn" : "tf-muted", text });
	}

	render() {
		const state = this.plugin.data.state;
		const data = this.plugin.data.reportData();
		if (!state || !data) return;
		this.renders++;
		const el = this.containerEl;
		el.empty();
		let raw: unknown;
		try {
			raw = this.source.trim() ? parseYaml(this.source) : {};
		} catch (e) {
			this.message(`TagFlow block: invalid YAML (${e instanceof Error ? e.message : String(e)})`, true);
			return;
		}
		const { spec, errors } = parseBlockSpec(raw);
		const active = state.project?.name ?? "";
		if (spec.project && active && spec.project !== active) {
			this.message(`This block belongs to the project "${spec.project}". Active project: "${active}". Switch the project in TagFlow Research to see it.`, true);
			return;
		}
		const label = (f: string, v: string) => valueLabel(state, f, v);
		const out = renderBlock(spec, data, label);
		const head = el.createDiv({ cls: "tf-block-head" });
		head.createSpan({ cls: "tf-muted", text: `TagFlow · ${active || data.projectName} · ${out.summary}` });
		const open = head.createEl("a", { cls: "tf-block-open", text: "Open in TagFlow", href: "#" });
		open.addEventListener("click", (ev) => {
			ev.preventDefault();
			this.openInView(spec);
		});
		for (const w of [...errors, ...out.warnings]) el.createDiv({ cls: "tf-block-warn", text: w });
		this.renderBody(el.createDiv({ cls: "tf-block-body" }), spec, out);
	}

	private renderBody(body: HTMLElement, spec: BlockSpec, out: BlockOutput) {
		if (out.matrix) {
			this.renderMatrix(body, out.matrix, spec.mode);
			return;
		}
		if (out.svg) {
			const doc = new DOMParser().parseFromString(out.svg, "image/svg+xml");
			const wrap = body.createDiv({ cls: "tf-chart-wrap" });
			wrap.appendChild(document.importNode(doc.documentElement, true));
			const details = body.createEl("details");
			details.createEl("summary", { text: "Table" });
			void MarkdownRenderer.render(this.plugin.app, out.markdown, details.createDiv(), this.sourcePath, this);
			return;
		}
		void MarkdownRenderer.render(this.plugin.app, out.markdown, body, this.sourcePath, this);
	}

	/** Heat table like the matrix tab; a cell opens its papers in TagFlow. */
	private renderMatrix(parent: HTMLElement, m: MatrixResult, mode: MatrixMode) {
		const state = this.plugin.data.state;
		if (!state) return;
		const label = (f: string, v: string) => valueLabel(state, f, v);
		const thin = this.plugin.settings.thinThreshold;
		const table = parent.createDiv({ cls: "tf-matrix-wrap" }).createEl("table", { cls: "tf-matrix" });
		const hr = table.createEl("thead").createEl("tr");
		hr.createEl("th", { cls: "tf-corner", text: `${fieldLabel(m.rowField)} \\ ${fieldLabel(m.colField)}` });
		hr.createEl("th", { cls: "tf-n", text: "n" });
		for (const c of m.cols) hr.createEl("th", { cls: "tf-col-head" }).createDiv({ text: label(m.colField, c) });
		const tbody = table.createEl("tbody");
		m.rows.forEach((r, i) => {
			const tr = tbody.createEl("tr");
			tr.createEl("th", { cls: "tf-row-head", text: label(m.rowField, r) });
			tr.createEl("td", { cls: "tf-n", text: String(m.rowTotals[i]) });
			m.cols.forEach((c, j) => {
				const n = m.counts[i][j];
				const td = tr.createEl("td", { cls: `tf-cell is-${cellClass(n, thin)}`, text: formatCell(m, i, j, mode) });
				const k = intensity(m, i, j, mode);
				td.style.setProperty("--tf-i", k.toFixed(3));
				if (k > 0.6) td.addClass("is-strong");
				const keys = m.cells[i][j];
				const head = `${label(m.rowField, r)} × ${label(m.colField, c)}`;
				const titles = keys.slice(0, MAX_TITLES).map((key) => state.corpus.byKey.get(key)?.shortName ?? key);
				setTooltip(td, [`${head}: ${n}`, ...titles, ...(keys.length > MAX_TITLES ? [`… ${keys.length - MAX_TITLES} more`] : [])].join("\n"));
				if (n) {
					td.addEventListener("click", () => {
						this.plugin.session.store.setScope({ label: head, keys });
						this.plugin.session.switchTab("matrix");
					});
				}
			});
		});
		const tf = table.createEl("tfoot").createEl("tr");
		tf.createEl("th", { text: "Total" });
		tf.createEl("td", { cls: "tf-n", text: String(m.total) });
		for (const t of m.colTotals) tf.createEl("td", { cls: "tf-n", text: String(t) });
	}

	/** Open the research view with the block's filter (and preset). */
	private openInView(spec: BlockSpec) {
		const session = this.plugin.session;
		const filter: FilterState = { facets: spec.filter, modes: {}, search: spec.search };
		session.store.setFilter(filter, null);
		const tab: Record<BlockView, TabId> = { matrix: "matrix", gaps: "gaps", timeline: "time", papers: "matrix", neighbors: "neighbors" };
		if (spec.view === "neighbors") {
			const ref = spec.reference.toLowerCase() === "planned" ? PLANNED_KEY : spec.reference;
			if (ref === PLANNED_KEY || session.state?.corpus.byKey.has(ref)) session.store.setReference(ref);
		}
		if (spec.view === "matrix" && spec.preset) session.openMatrixPreset(spec.preset);
		else session.switchTab(tab[spec.view]);
	}
}

/** Text of a ```tagflow block for the given view state. */
export function blockSource(plugin: TagFlowPlugin, spec: Partial<BlockSpec> & { view: BlockView }): string {
	const yaml = plugin.data.yaml.stringify(blockObject(spec));
	return "```" + BLOCK_LANGUAGE + "\n" + yaml.replace(/\n*$/, "\n") + "```\n";
}

/** Global filter of the view as block fields (selection and facet modes are not part of a block). */
export function filterForBlock(plugin: TagFlowPlugin, f: FilterState): Pick<BlockSpec, "filter" | "search" | "base"> {
	const filter: BlockSpec["filter"] = {};
	for (const [field, st] of Object.entries(f.facets)) if (Object.keys(st).length) filter[field] = { ...st };
	// With excluded and context papers shown, the view counts them unless the inclusion facet narrows it.
	const base = plugin.settings.showExcluded && !filter.inclusion ? "all" : "included";
	return { filter, search: f.search, base };
}

export function registerCodeBlock(plugin: TagFlowPlugin) {
	plugin.registerMarkdownCodeBlockProcessor(BLOCK_LANGUAGE, (source, el, ctx) => {
		ctx.addChild(new TagflowBlock(el, plugin, source, ctx.sourcePath));
	});
}
