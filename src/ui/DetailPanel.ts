import { FIELD_BY_ID, activeSchema, fieldLabel } from "../data/fields";
import { PLANNED_KEY } from "../data/store";
import type { Paper } from "../types";
import { aiLabel } from "../data/aiScreening";
import { Notice } from "obsidian";
import { ViewContext, button, paperLine, select, topicChip, valueLabel, yearLabel } from "./common";
import { Annotation, NoteRegion, otherRegions } from "../data/zotflow";
import { ExtractionEditor, emptyRecord } from "./ExtractionEditor";
import { checkRecord, renderIssues, renderPromptLinks } from "./promptActions";
import type { Work } from "../citations/model";
import { renderWork } from "./CitationsTab";

type SortKey = "year" | "topic" | "title" | "similarity";

/** Right column: paper list of the current filter, or the detail of the selected paper. */
export class DetailPanel {
	private sort: SortKey = "year";
	private limit = 200;
	/** Key of the paper whose extraction is being edited. */
	private editing: string | null = null;
	private annoColors = new Set<string>();
	private annoTag = "";

	constructor(private ctx: ViewContext, private root: HTMLElement) {}

	update() {
		// Keep an open form: re-rendering would drop unsaved input.
		if (this.editing && this.editing === this.ctx.store.selected && this.root.querySelector(".tf-editor")) return;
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
		head.createEl("h4", { text: store.scope ? store.scope.label : "Papers in filter" });
		head.createSpan({ cls: "tf-muted", text: `${papers.length}` });
		const ref = store.reference;
		const sim = this.ctx.similarity();
		const refIdx = ref === PLANNED_KEY ? 0 : sim.matrix.index.get(ref);
		const opts: { value: string; label: string }[] = [
			{ value: "year", label: "Year (newest first)" },
			{ value: "topic", label: "Topic" },
			{ value: "title", label: "Title" },
			{ value: "similarity", label: "Similarity to reference" },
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
			this.root.createDiv({ cls: "tf-muted tf-small", text: `Reference: ${refName} (Neighbors tab)` });
		}
		const list = this.root.createDiv({ cls: "tf-paper-list" });
		for (const p of papers.slice(0, this.limit)) {
			paperLine(this.ctx, list, p, this.sort === "similarity" ? simOf(p.key).toFixed(2) : undefined);
		}
		if (papers.length > this.limit) {
			button(this.root, `${papers.length - this.limit} more`, () => {
				this.limit += 200;
				this.update();
			});
		}
		if (papers.length === 0) this.root.createDiv({ cls: "tf-empty", text: "No papers in the filter." });
	}

	private renderDetail(p: Paper) {
		const { ctx } = this;
		const state = ctx.data();
		const parsed = state.notes.get(p.key);
		const bar = this.root.createDiv({ cls: "tf-detail-bar" });
		button(bar, "← List", () => {
			this.editing = null;
			ctx.store.select(null);
		});
		if (p.note) button(bar, "Note", (ev) => ctx.openNote(p, ev.ctrlKey || ev.metaKey));
		const pdf = parsed?.body.attachments.find((a) => /\.pdf$/i.test(a.name)) ?? parsed?.body.attachments[0];
		if (pdf) button(bar, "PDF", () => window.open(pdf.link));
		const doi = p.note?.doi ? `https://doi.org/${p.note.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, "")}` : "";
		const link = doi || p.note?.url;
		if (link) button(bar, doi ? "DOI" : "URL", () => window.open(link, "_blank"));
		const zlink = zoteroLink(state.project?.library ?? "", p.key);
		if (zlink) button(bar, "Zotero", () => window.open(zlink));
		const fav = p.values.favorite?.length > 0;
		const favBtn = button(bar, fav ? "★ Favorite" : "☆ Favorite", () => void ctx.plugin.data.toggleFavorite(p.key));
		favBtn.toggleClass("is-fav", fav);
		button(bar, "Similar", () => {
			ctx.store.setReference(p.key);
			ctx.switchTab("neighbors");
		});

		// title card
		const card = this.root.createDiv({ cls: "tf-title-card" });
		const head = card.createDiv({ cls: "tf-detail-title" });
		topicChip(head, p);
		head.createEl("h3", { text: p.title });
		const meta = card.createDiv({ cls: "tf-detail-meta" });
		if (p.note?.creators.length) meta.createDiv({ text: p.note.creators.join("; ") });
		const vt = p.values.venue_type?.[0];
		meta.createDiv({ text: [yearLabel(p), p.venue, vt && vt !== "unknown" ? vt : "", p.reviewStatus].filter(Boolean).join(" · ") });
		meta.createDiv({ cls: "tf-muted", text: `${p.key}${p.note?.citationKey ? " · @" + p.note.citationKey : ""} · ${p.topic || "no topic"}` });
		meta.createDiv({
			cls: "tf-read-status",
			text: `Reading status: ${p.readStatus ? valueLabel(state, "reading", p.readStatus) : "no status"}${p.readStatusDate ? " (since " + p.readStatusDate.slice(0, 10) + ")" : ""}`,
		});
		if (p.ai) {
			const ai = p.ai;
			const box = meta.createEl("details", { cls: "tf-ai-box" });
			const sum = box.createEl("summary", { text: "AI style:" });
			const badge = sum.createSpan({ cls: "tf-ai-badge", text: aiLabel(ai) });
			badge.dataset.level = ai.level;
			const ul = box.createEl("ul");
			if (ai.markers.length) ul.createEl("li", { text: `Markers: ${ai.markers.join(", ")}` });
			for (const [k, v] of Object.entries(ai.signals)) ul.createEl("li", { text: `${k.replace(/_/g, " ")}: ${v}` });
			if (ai.words !== null) ul.createEl("li", { text: `Words analysed: ${ai.words}` });
		}
		const flags = card.createDiv({ cls: "tf-chips" });
		if (p.context) flags.createSpan({ cls: "tf-chip", text: `context: ${p.context}` });
		else if (!p.included) flags.createSpan({ cls: "tf-chip tf-chip-warn", text: `excluded${p.exclusionCriterion ? ": " + p.exclusionCriterion : ""}` });
		if (!p.note) flags.createSpan({ cls: "tf-chip tf-chip-warn", text: "no ZotFlow note" });
		if (!p.extracted && !p.context) flags.createSpan({ cls: "tf-chip tf-chip-warn", text: "not extracted" });
		if (state.pending.has(p.key)) flags.createSpan({ cls: "tf-chip tf-chip-warn", text: "saved to Zotero, not yet synced" });
		for (const g of p.values.group) flags.createSpan({ cls: "tf-chip", text: valueLabel(state, "group", g) });

		const clusters = ctx.clusters;
		const c = clusters?.byKey.get(p.key);
		if (clusters && c !== undefined) {
			const box = this.root.createEl("details", { cls: "tf-cluster-box" });
			box.createEl("summary", { text: `Cluster ${c + 1} (${clusters.size(c)} papers): typical features` });
			const ul = box.createEl("ul");
			for (const f of clusters.profile(c)) {
				ul.createEl("li", {
					text: `${FIELD_BY_ID.get(f.field)?.short ?? f.field}: ${valueLabel(state, f.field, f.value)} (${f.count}, ${Math.round(f.share * 100)} %, ×${f.lift.toFixed(1)})`,
				});
			}
		}

		if (p.keyFinding && this.editing !== p.key) {
			this.root.createEl("h5", { text: "Key finding" });
			this.root.createDiv({ cls: "tf-key-finding", text: p.keyFinding });
		}

		this.renderData(p);
		if (parsed) this.renderAnnotations(p, parsed.body.annotations);
		if (parsed) this.renderChildNotes(p, otherRegions(parsed.body));
		this.renderCitations(p);
	}

	private renderData(p: Paper) {
		const { ctx } = this;
		const state = ctx.data();
		const sec = this.root.createDiv({ cls: "tf-section" });
		const head = sec.createDiv({ cls: "tf-section-head" });
		head.createEl("h5", { text: "Extracted data" });
		const project = state.project;
		const base = state.notes.get(p.key)?.extraction?.record ?? state.legacy.find((e) => e.key === p.key)?.record ?? null;
		if (project && this.editing !== p.key) {
			button(head, base ? "Edit" : "Add extraction", () => {
				this.editing = p.key;
				this.update();
			});
			const ex = state.notes.get(p.key)?.extraction;
			if (ex && p.note) button(head, "In note", () => ctx.openNote(p, false, ex.line));
			renderPromptLinks(sec, ctx, project, p, base);
			if (base && base.schemaVersion !== null) renderIssues(sec, checkRecord(project, base));
		}
		if (project && this.editing === p.key) {
			const box = sec.createDiv();
			new ExtractionEditor(
				box,
				{ app: ctx.app, yaml: ctx.plugin.data.yaml, project },
				base ?? emptyRecord(project.name, project.schema),
				async (r) => {
					await ctx.plugin.data.saveExtraction(p.key, r);
					this.editing = null;
					new Notice("TagFlow: saved to Zotero. Syncing ZotFlow …");
				},
				() => {
					this.editing = null;
					this.update();
				}
			).render();
			return;
		}

		const table = sec.createEl("table", { cls: "tf-kv" });
		const row = (k: string, v: string, evidenceKey?: string) => {
			const tr = table.createEl("tr");
			tr.createEl("th", { text: k });
			const td = tr.createEl("td");
			if (v) td.setText(v);
			else td.createSpan({ cls: "tf-muted", text: "not extracted" });
			const ev = evidenceKey ? p.evidence[evidenceKey] : undefined;
			if (ev) {
				const d = td.createEl("details", { cls: "tf-evidence" });
				d.createEl("summary", { text: "Evidence" });
				d.createDiv({ text: ev });
			}
		};
		const shown = new Set<string>();
		const skipRoles = new Set(["title", "venue", "key_finding", "comment", "status"]);
		for (const f of activeSchema().fields) {
			if (f.role && skipRoles.has(f.role)) continue;
			shown.add(f.id);
			if (f.type === "object") {
				const obj = p.objects[f.id] ?? {};
				const keys = [...f.keys.map((k) => k.key), ...Object.keys(obj).filter((k) => !f.keys.some((x) => x.key === k))];
				if (!keys.length) row(fieldLabel(f.id), "", f.id);
				keys.forEach((k, i) => row(`${f.short} ${f.keys.find((x) => x.key === k)?.label ?? k}`, obj[k] ?? "", i === 0 ? f.id : undefined));
			} else if (f.type === "text" || f.type === "number") {
				row(fieldLabel(f.id), p.text[f.id] ?? "", f.id);
			} else {
				row(fieldLabel(f.id), (p.raw[f.id] ?? []).join(" · "), f.id);
			}
		}
		const other = Object.entries(p.evidence).filter(([k]) => !shown.has(k));
		if (other.length) {
			const d = sec.createEl("details", { cls: "tf-evidence" });
			d.createEl("summary", { text: `More evidence (${other.length})` });
			for (const [k, v] of other) d.createDiv({ text: `${k}: ${v}` });
		}
		if (p.comment) {
			const f = activeSchema().fields.find((x) => x.role === "comment");
			sec.createEl("h6", { text: f?.label ?? "Comment" });
			sec.createDiv({ cls: "tf-small", text: p.comment });
		}
	}

	private renderAnnotations(p: Paper, all: Annotation[]) {
		const sec = this.root.createEl("details", { cls: "tf-section tf-annotations" });
		sec.open = all.length > 0;
		sec.createEl("summary", { text: `Annotations (${all.length})` });
		if (!all.length) {
			sec.createDiv({ cls: "tf-muted tf-small", text: "No annotations in the PDF." });
			return;
		}
		const colors = [...new Set(all.map((a) => a.color))];
		const tags = [...new Set(all.flatMap((a) => a.tags))].sort();
		const filter = sec.createDiv({ cls: "tf-chips" });
		const list = sec.createDiv({ cls: "tf-anno-list" });
		const draw = () => {
			list.empty();
			const shown = all
				.filter((a) => (!this.annoColors.size || this.annoColors.has(a.color)) && (!this.annoTag || a.tags.includes(this.annoTag)))
				.sort((a, b) => (parseFloat(a.page) || 0) - (parseFloat(b.page) || 0) || a.line - b.line);
			for (const a of shown) {
				const item = list.createDiv({ cls: "tf-anno" });
				item.style.setProperty("--tf-anno-color", a.color);
				const top = item.createDiv({ cls: "tf-anno-top" });
				top.createSpan({ cls: "tf-muted", text: `p. ${a.page || "?"} · ${a.type}` });
				if (p.note) {
					const inNote = top.createEl("a", { cls: "tf-link", text: "in note" });
					inNote.addEventListener("click", (ev) => {
						ev.stopPropagation();
						this.ctx.openNote(p, false, a.line);
					});
				}
				if (a.text) item.createDiv({ cls: "tf-anno-text", text: a.text });
				if (a.comment) item.createDiv({ cls: "tf-anno-comment", text: a.comment });
				if (a.tags.length) item.createDiv({ cls: "tf-muted tf-small", text: a.tags.map((t) => "#" + t).join(" ") });
				if (a.link) {
					item.addClass("is-link");
					item.setAttr("title", "Open in ZotFlow reader");
					item.addEventListener("click", () => window.open(a.link));
				}
			}
			if (!shown.length) list.createDiv({ cls: "tf-muted tf-small", text: "No annotation matches the filter." });
		};
		for (const col of colors) {
			const chip = filter.createSpan({ cls: "tf-chip tf-anno-swatch" });
			chip.style.setProperty("--tf-anno-color", col);
			chip.toggleClass("is-on", this.annoColors.has(col));
			chip.setAttr("title", col);
			chip.addEventListener("click", () => {
				if (this.annoColors.has(col)) this.annoColors.delete(col);
				else this.annoColors.add(col);
				chip.toggleClass("is-on", this.annoColors.has(col));
				draw();
			});
		}
		if (tags.length) {
			select(filter, [{ value: "", label: "all tags" }, ...tags.map((t) => ({ value: t, label: "#" + t }))], this.annoTag, (v) => {
				this.annoTag = v;
				draw();
			});
		}
		draw();
	}

	private renderChildNotes(p: Paper, regions: NoteRegion[]) {
		if (!regions.length) return;
		const sec = this.root.createEl("details", { cls: "tf-section" });
		sec.createEl("summary", { text: `Notes (${regions.length})` });
		for (const r of regions) {
			const d = sec.createEl("details", { cls: "tf-child-note" });
			d.createEl("summary", { text: r.title || r.key });
			d.createDiv({ cls: "tf-small tf-prewrap", text: r.text.replace(/^\s*(\*\*|__)?[^\n]*(\*\*|__)?\n+/, "").trim() });
			if (p.note) {
				const a = d.createEl("a", { cls: "tf-link", text: "edit in note" });
				a.addEventListener("click", () => this.ctx.openNote(p, false, r.line));
			}
		}
	}

	private renderCitations(p: Paper) {
		const state = this.ctx.data();
		const cit = state.citations;
		if (!cit) return;
		const byKey = state.corpus.byKey;
		const out = cit.edges.filter((e) => e.from === p.key).map((e) => byKey.get(e.to)).filter((x): x is Paper => !!x);
		const inc = cit.edges.filter((e) => e.to === p.key).map((e) => byKey.get(e.from)).filter((x): x is Paper => !!x);
		const refs = cit.refs.get(p.key);
		const citing = cit.citedBy.get(p.key);
		const sec = this.root.createEl("details", { cls: "tf-section" });
		const total = refs ? ` · ${refs.length} references` : "";
		sec.createEl("summary", { text: `Citations (cites ${out.length} · cited by ${inc.length} loaded papers${total})` });
		for (const [title, list] of [["cites", out], ["cited by", inc]] as const) {
			if (!list.length) continue;
			sec.createEl("h6", { text: title });
			const box = sec.createDiv({ cls: "tf-paper-list" });
			for (const q of list) paperLine(this.ctx, box, q);
		}
		for (const [title, list] of [["All references", refs], ["Citing works", citing]] as const) {
			if (!list?.length) continue;
			const d = sec.createEl("details", { cls: "tf-work-list" });
			const inLib = list.filter((m) => m.key).length;
			d.createEl("summary", { text: `${title} (${list.length}, ${inLib} in library)` });
			const sorted = [...list].sort((a, b) => Number(!!b.key) - Number(!!a.key) || (b.work.year ?? 0) - (a.work.year ?? 0));
			for (const m of sorted) {
				const row = d.createDiv({ cls: "tf-work-row" });
				const loaded = m.key ? byKey.get(m.key) : undefined;
				row.createSpan({ cls: "tf-work-mark", text: loaded ? "●" : m.key ? "◐" : "○" }).setAttr(
					"title",
					loaded ? "loaded in TagFlow" : m.key ? "in your Zotero library" : "not in your library"
				);
				if (loaded) {
					const a = row.createEl("a", { cls: "tf-link", text: loaded.shortName });
					a.addEventListener("click", () => this.ctx.store.select(loaded.key));
					row.createSpan({ cls: "tf-muted tf-small", text: ` ${m.work.title}` });
				} else renderWork(row, m.work);
				if (!m.key) button(row, "+", () => void this.addWork(m.work), "tf-link").setAttr("title", "Add to Zotero (project inbox)");
			}
		}
	}

	private async addWork(w: Work) {
		try {
			new Notice(`TagFlow: ${await this.ctx.plugin.data.addPaper(w)}`);
		} catch (e) {
			new Notice(`TagFlow: ${e instanceof Error ? e.message : String(e)}`, 8000);
		}
	}
}

/** zotero://select link of an item in a group or user library. */
export function zoteroLink(library: string, key: string): string | null {
	const g = /^group:(\d+)$/.exec(library);
	if (g) return `zotero://select/groups/${g[1]}/items/${key}`;
	if (/^user(:\d+)?$/.test(library)) return `zotero://select/library/items/${key}`;
	return null;
}
