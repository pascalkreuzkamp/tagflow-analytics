import { Notice, setTooltip } from "obsidian";
import { MatrixMode, MatrixResult, MatrixSort, arrange, cellClass, crossTab, formatCell, intensity } from "../analysis/matrix";
import { FIELDS, resolveField } from "../data/fields";
import { orderedValues } from "../data/store";
import { matrixToCsv, matrixToMarkdown } from "../export";
import type { MatrixAxis } from "../types";
import { ViewContext, button, checkbox, copyToClipboard, fieldLabel, labelled, select } from "./common";
import type { Tab, UpdateReason } from "./ResearchView";

const MAX_TITLES = 12;

/** Heatmap of two dimensions under the global filter. */
export class MatrixTab implements Tab {
	private el!: HTMLElement;
	private presetId = "topic_x_features";
	private rows: MatrixAxis = { field: "topic" };
	private cols: MatrixAxis = { field: "group" };
	private mode: MatrixMode = "abs";
	private sort: MatrixSort = "schema";
	private hideEmpty = false;
	private selectedCell: string | null = null;
	private last: MatrixResult | null = null;
	private initialised = false;

	constructor(private ctx: ViewContext) {}

	mount(el: HTMLElement) {
		this.el = el;
	}

	destroy() {}

	update(reason: UpdateReason) {
		if (reason === "selection" || reason === "reference") return;
		if (!this.initialised) {
			this.initialised = true;
			this.applyPreset(this.presetId, false);
			return;
		}
		this.render();
	}

	applyPreset(id: string, render = true) {
		const p = this.ctx.data().config.matrix_presets.find((x) => x.id === id);
		if (!p) {
			new Notice(`Matrix-Preset „${id}“ nicht gefunden`);
			if (render) this.render();
			return;
		}
		this.initialised = true;
		this.presetId = id;
		this.rows = { field: resolveField(p.rows.field) ?? p.rows.field, values: p.rows.values };
		this.cols = { field: resolveField(p.cols.field) ?? p.cols.field, values: p.cols.values };
		this.selectedCell = null;
		if (p.filter && Object.keys(p.filter).length) {
			const store = this.ctx.store;
			store.setFilter({ ...store.filter, facets: { ...store.filter.facets, ...p.filter } }, store.scope);
			return; // filter event renders
		}
		this.render();
	}

	private axisValues(axis: MatrixAxis): string[] {
		const c = this.ctx.data().corpus;
		const all = orderedValues(c.papers, axis.field, c.order[axis.field]);
		if (!axis.values) return all;
		return axis.values.filter((v) => all.includes(v) || c.order[axis.field]?.includes(v) || axis.field === "group");
	}

	private compute(): MatrixResult {
		const papers = this.ctx.filteredNoScope();
		const m = crossTab(papers, this.rows.field, this.cols.field, this.axisValues(this.rows), this.axisValues(this.cols));
		return arrange(m, { hideEmpty: this.hideEmpty, sort: this.sort });
	}

	private render() {
		const { ctx } = this;
		const state = ctx.data();
		this.el.empty();
		const bar = this.el.createDiv({ cls: "tf-toolbar" });
		const presetOpts = [{ value: "", label: "– eigene Auswahl –" }, ...state.config.matrix_presets.map((p) => ({ value: p.id, label: p.label }))];
		select(labelled(bar, "Preset"), presetOpts, this.presetId, (v) => (v ? this.applyPreset(v) : undefined));
		const fieldOpts = FIELDS.filter((f) => f.matrix && (f.id !== "tags" || ctx.plugin.settings.tagFacet)).map((f) => ({ value: f.id, label: fieldLabel(f.id) }));
		select(labelled(bar, "Zeilen"), fieldOpts, this.rows.field, (v) => {
			this.rows = { field: v };
			this.presetId = "";
			this.render();
		});
		select(labelled(bar, "Spalten"), fieldOpts, this.cols.field, (v) => {
			this.cols = { field: v };
			this.presetId = "";
			this.render();
		});
		button(bar, "⇄", () => {
			[this.rows, this.cols] = [this.cols, this.rows];
			this.presetId = "";
			this.render();
		}).setAttr("aria-label", "Zeilen und Spalten tauschen");
		select(
			labelled(bar, "Anzeige"),
			[
				{ value: "abs", label: "absolut" },
				{ value: "row", label: "Anteil an Zeile" },
				{ value: "col", label: "Anteil an Spalte" },
			],
			this.mode,
			(v) => {
				this.mode = v as MatrixMode;
				this.render();
			}
		);
		select(
			labelled(bar, "Sortierung"),
			[
				{ value: "schema", label: "Schema" },
				{ value: "total", label: "nach Summe" },
			],
			this.sort,
			(v) => {
				this.sort = v as MatrixSort;
				this.render();
			}
		);
		checkbox(bar, "n = 0 ausblenden", this.hideEmpty, (v) => {
			this.hideEmpty = v;
			this.render();
		});

		const m = this.compute();
		this.last = m;
		const exp = this.el.createDiv({ cls: "tf-toolbar tf-toolbar-sub" });
		const n = ctx.filteredNoScope().length;
		exp.createSpan({
			cls: "tf-muted",
			text: `${n} Paper im Filter · ${m.total} mit einem Zeilenwert · leer = Lücke, 1–${ctx.plugin.settings.thinThreshold} = dünn`,
		});
		button(exp, "Markdown kopieren", () => void this.copyMarkdown());
		button(exp, "CSV speichern", () => void this.saveCsv());

		this.renderTable(m);
	}

	private renderTable(m: MatrixResult) {
		const { ctx } = this;
		const thin = ctx.plugin.settings.thinThreshold;
		const wrap = this.el.createDiv({ cls: "tf-matrix-wrap" });
		const table = wrap.createEl("table", { cls: "tf-matrix" });
		const thead = table.createEl("thead").createEl("tr");
		thead.createEl("th", { cls: "tf-corner", text: `${fieldLabel(m.rowField)} \\ ${fieldLabel(m.colField)}` });
		thead.createEl("th", { cls: "tf-n", text: "n" });
		m.cols.forEach((c, j) => {
			const th = thead.createEl("th", { cls: "tf-col-head" });
			th.createDiv({ text: ctx.label(m.colField, c) });
			th.setAttr("title", c);
			th.addEventListener("click", () => this.scopeAxis("col", j, m));
		});
		const tbody = table.createEl("tbody");
		m.rows.forEach((r, i) => {
			const tr = tbody.createEl("tr");
			const th = tr.createEl("th", { cls: "tf-row-head", text: ctx.label(m.rowField, r) });
			th.setAttr("title", r);
			th.addEventListener("click", () => this.scopeAxis("row", i, m));
			tr.createEl("td", { cls: "tf-n", text: String(m.rowTotals[i]) });
			m.cols.forEach((c, j) => {
				const n = m.counts[i][j];
				const td = tr.createEl("td", { cls: `tf-cell is-${cellClass(n, thin)}` });
				td.style.setProperty("--tf-i", intensity(m, i, j, this.mode).toFixed(3));
				if (intensity(m, i, j, this.mode) > 0.6) td.addClass("is-strong");
				td.setText(formatCell(m, i, j, this.mode));
				const id = `${r}\u0000${c}`;
				if (this.selectedCell === id) td.addClass("is-selected");
				const keys = m.cells[i][j];
				const titles = keys.slice(0, MAX_TITLES).map((k) => {
					const p = ctx.data().corpus.byKey.get(k);
					return p ? `${p.shortName} (${p.key})` : k;
				});
				const head = `${ctx.label(m.rowField, r)} × ${ctx.label(m.colField, c)}: ${n}`;
				setTooltip(td, [head, ...titles, ...(keys.length > MAX_TITLES ? [`… ${keys.length - MAX_TITLES} weitere`] : [])].join("\n"), {
					placement: "top",
				});
				td.addEventListener("click", () => {
					this.selectedCell = id;
					ctx.store.setScope({ label: head.replace(/: \d+$/, ""), keys });
				});
			});
		});
		const tfoot = table.createEl("tfoot").createEl("tr");
		tfoot.createEl("th", { text: "Summe" });
		tfoot.createEl("td", { cls: "tf-n", text: String(m.total) });
		for (const t of m.colTotals) tfoot.createEl("td", { cls: "tf-n", text: String(t) });

		const legend = this.el.createDiv({ cls: "tf-matrix-legend" });
		legend.createSpan({ cls: "tf-cell is-gap tf-legend-swatch", text: "0" });
		legend.createSpan({ text: "Lücke" });
		legend.createSpan({ cls: "tf-cell is-thin tf-legend-swatch", text: String(Math.min(1, thin) || 1) });
		legend.createSpan({ text: `dünn (≤ ${thin})` });
		legend.createSpan({ cls: "tf-muted", text: "Klick auf Zelle oder Kopf: Paper als Auswahl übernehmen" });
	}

	private scopeAxis(which: "row" | "col", idx: number, m: MatrixResult) {
		const field = which === "row" ? m.rowField : m.colField;
		const value = which === "row" ? m.rows[idx] : m.cols[idx];
		const keys = this.ctx.filteredNoScope().filter((p) => (p.values[field] ?? []).includes(value)).map((p) => p.key);
		this.selectedCell = null;
		this.ctx.store.setScope({ label: `${fieldLabel(field)}: ${this.ctx.label(field, value)}`, keys });
	}

	private corner(m: MatrixResult) {
		return `${fieldLabel(m.rowField)} × ${fieldLabel(m.colField)}`;
	}

	private async copyMarkdown() {
		const m = this.last;
		if (!m) return;
		const md = matrixToMarkdown(m, (f, v) => this.ctx.label(f, v), this.mode, this.corner(m));
		await copyToClipboard(md);
		new Notice("Matrix als Markdown kopiert");
	}

	private async saveCsv() {
		const m = this.last;
		if (!m) return;
		const csv = matrixToCsv(m, (f, v) => this.ctx.label(f, v), this.corner(m));
		const slug = (this.presetId || `${m.rowField}_x_${m.colField}`).replace(/[^\w-]+/g, "_");
		const stamp = new Date().toISOString().slice(0, 10);
		try {
			const path = await this.ctx.plugin.data.writeExport(`tagflow-matrix-${slug}-${stamp}.csv`, csv);
			new Notice(`CSV gespeichert: ${path}`);
		} catch (e) {
			new Notice(`CSV nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`);
		}
	}
}
