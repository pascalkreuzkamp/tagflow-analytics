import { EXTRACTION_VALUE_FIELDS, FIELD_BY_ID, fieldLabel } from "../data/fields";
import { PLANNED_KEY } from "../data/store";
import type { Paper } from "../types";
import { ViewContext, button, paperLine, select, topicChip, valueLabel, yearLabel } from "./common";

type SortKey = "year" | "topic" | "title" | "similarity";

const DETAIL_FIELDS = [
	"D1_model_class",
	"D2_encoder",
	"D3_planner",
	"D4_efficiency_method",
	"D5_module",
	"D7_shift",
	"D8_efficiency_hardware",
	"D8_success_setting",
	"D9_measurement_levels",
	"D10_metrics",
	"D11_calibration_data",
	"D12_environments",
	"D12_environment_categories",
	"D13_research_type",
	"D15_code",
	"D16_task_drives_compression",
	"X_efficiency_x_robustness",
	"X_compression_vs_success_proxy",
];

/** Right column: paper list of the current filter, or the detail of the selected paper. */
export class DetailPanel {
	private sort: SortKey = "year";
	private limit = 200;

	constructor(private ctx: ViewContext, private root: HTMLElement) {}

	update() {
		const scroll = this.root.scrollTop;
		this.root.empty();
		const key = this.ctx.store.selected;
		const p = key ? this.ctx.data().corpus.byKey.get(key) : undefined;
		if (p) this.renderDetail(p);
		else this.renderList();
		this.root.scrollTop = key ? 0 : scroll;
	}

	private renderList() {
		const { store } = this.ctx;
		const papers = [...this.ctx.filtered()];
		const head = this.root.createDiv({ cls: "tf-detail-head" });
		head.createEl("h4", { text: store.scope ? store.scope.label : "Paper im Filter" });
		head.createSpan({ cls: "tf-muted", text: `${papers.length}` });
		const ref = store.reference;
		const sim = this.ctx.similarity();
		const refIdx = ref === PLANNED_KEY ? 0 : sim.matrix.index.get(ref);
		const opts: { value: string; label: string }[] = [
			{ value: "year", label: "Jahr (neu zuerst)" },
			{ value: "topic", label: "Thema" },
			{ value: "title", label: "Titel" },
			{ value: "similarity", label: "Ähnlichkeit zum Bezug" },
		];
		select(head, opts, this.sort, (v) => {
			this.sort = v as SortKey;
			this.update();
		});
		const simOf = (k: string) => {
			const j = sim.matrix.index.get(k);
			return refIdx === undefined || j === undefined ? 0 : sim.matrix.get(refIdx, j);
		};
		const by: Record<SortKey, (a: Paper, b: Paper) => number> = {
			year: (a, b) => (b.month ?? String(b.year ?? "")).localeCompare(a.month ?? String(a.year ?? "")) || a.shortName.localeCompare(b.shortName),
			topic: (a, b) => a.topic.localeCompare(b.topic) || a.shortName.localeCompare(b.shortName),
			title: (a, b) => a.title.localeCompare(b.title),
			similarity: (a, b) => simOf(b.key) - simOf(a.key),
		};
		papers.sort(by[this.sort]);
		if (this.sort === "similarity") {
			const refName = ref === PLANNED_KEY ? this.ctx.data().config.planned_paper.label : ref;
			this.root.createDiv({ cls: "tf-muted tf-small", text: `Bezug: ${refName} (Reiter Nachbarn)` });
		}
		const list = this.root.createDiv({ cls: "tf-paper-list" });
		for (const p of papers.slice(0, this.limit)) {
			paperLine(this.ctx, list, p, this.sort === "similarity" ? simOf(p.key).toFixed(2) : undefined);
		}
		if (papers.length > this.limit) {
			button(this.root, `${papers.length - this.limit} weitere zeigen`, () => {
				this.limit += 200;
				this.update();
			});
		}
		if (papers.length === 0) this.root.createDiv({ cls: "tf-empty", text: "Kein Paper im Filter." });
	}

	private renderDetail(p: Paper) {
		const { ctx } = this;
		const state = ctx.data();
		const bar = this.root.createDiv({ cls: "tf-detail-bar" });
		button(bar, "← Liste", () => ctx.store.select(null));
		if (p.note) button(bar, "Notiz öffnen", (ev) => ctx.openNote(p, ev.ctrlKey || ev.metaKey));
		const link = p.note?.doi ? `https://doi.org/${p.note.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, "")}` : p.note?.url;
		if (link) button(bar, p.note?.doi ? "DOI öffnen" : "URL öffnen", () => window.open(link, "_blank"));
		button(bar, "Ähnliche Paper", () => {
			ctx.store.setReference(p.key);
			ctx.switchTab("neighbors");
		});

		const head = this.root.createDiv({ cls: "tf-detail-title" });
		topicChip(head, p);
		head.createEl("h3", { text: p.title });
		const meta = this.root.createDiv({ cls: "tf-detail-meta" });
		meta.createDiv({ text: `${p.key}${p.note?.citationKey ? " · @" + p.note.citationKey : ""}` });
		if (p.note?.creators.length) meta.createDiv({ text: p.note.creators.join("; ") });
		meta.createDiv({ text: [yearLabel(p), p.venue, p.reviewStatus].filter(Boolean).join(" · ") });
		meta.createDiv({ text: `Thema: ${p.topic || "–"} · Achsen: ${p.raw.axes.join(", ") || "–"}` });
		meta.createDiv({
			cls: "tf-read-status",
			text: `Lesestatus: ${p.readStatus ? valueLabel(state, "reading", p.readStatus) : "kein Status"}${p.readStatusDate ? " (seit " + p.readStatusDate.slice(0, 10) + ")" : ""}`,
		});
		if (!p.included) meta.createDiv({ cls: "tf-chip tf-chip-warn", text: `ausgeschlossen${p.exclusionCriterion ? ": " + p.exclusionCriterion : ""}` });
		if (!p.note) meta.createDiv({ cls: "tf-chip tf-chip-warn", text: "ohne Notiz" });
		if (!p.extracted) meta.createDiv({ cls: "tf-chip tf-chip-warn", text: "nicht extrahiert" });

		const groups = p.values.group.map((g) => valueLabel(state, "group", g));
		if (groups.length) {
			const g = this.root.createDiv({ cls: "tf-chips" });
			for (const x of groups) g.createSpan({ cls: "tf-chip", text: x });
		}

		const clusters = ctx.clusters;
		const c = clusters?.byKey.get(p.key);
		if (clusters && c !== undefined) {
			const box = this.root.createDiv({ cls: "tf-cluster-box" });
			box.createEl("h5", { text: `Cluster ${c + 1} (${clusters.size(c)} Paper): typische Merkmale` });
			const ul = box.createEl("ul");
			for (const f of clusters.profile(c)) {
				ul.createEl("li", {
					text: `${FIELD_BY_ID.get(f.field)?.short ?? f.field}: ${valueLabel(state, f.field, f.value)} (${f.count}, ${Math.round(f.share * 100)} %, ×${f.lift.toFixed(1)})`,
				});
			}
		}

		if (p.keyFinding) {
			this.root.createEl("h5", { text: "Kernaussage" });
			this.root.createDiv({ cls: "tf-key-finding", text: p.keyFinding });
		}

		this.root.createEl("h5", { text: "Merkmale" });
		const table = this.root.createEl("table", { cls: "tf-kv" });
		const row = (k: string, v: string, evidenceKey?: string) => {
			const tr = table.createEl("tr");
			tr.createEl("th", { text: k });
			const td = tr.createEl("td");
			if (v) td.setText(v);
			else td.createSpan({ cls: "tf-muted", text: "nicht extrahiert" });
			const ev = evidenceKey ? p.evidence[evidenceKey] : undefined;
			if (ev) {
				const d = td.createEl("details", { cls: "tf-evidence" });
				d.createEl("summary", { text: "Beleg" });
				d.createDiv({ text: ev });
			}
		};
		for (const f of DETAIL_FIELDS) {
			if (!(EXTRACTION_VALUE_FIELDS as readonly string[]).includes(f)) continue;
			row(fieldLabel(f), (p.raw[f] ?? []).join(" · "), f);
		}
		row("D2b Encodergröße", p.encoderSize, "D2_encoder_size");
		for (const [k, v] of Object.entries(p.strength)) row(`D6 ${k}`, v, k === "bits" ? "D6_strength" : undefined);
		for (const [k, v] of Object.entries(p.statistics)) row(`D14 ${k}`, v, k === "episodes" ? "D14_statistics" : undefined);

		const other = Object.entries(p.evidence).filter(([k]) => !DETAIL_FIELDS.includes(k) && !["D2_encoder_size", "D6_strength", "D14_statistics"].includes(k));
		if (other.length) {
			const d = this.root.createEl("details", { cls: "tf-evidence" });
			d.createEl("summary", { text: `Weitere Belege (${other.length})` });
			for (const [k, v] of other) d.createDiv({ text: `${k}: ${v}` });
		}
		if (p.schemaGaps) {
			this.root.createEl("h5", { text: "Schemalücken" });
			this.root.createDiv({ cls: "tf-small", text: p.schemaGaps });
		}
	}
}
