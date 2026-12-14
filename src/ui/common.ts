import type { App } from "obsidian";
import type { DataState } from "../DataService";
import type TagFlowPlugin from "../../main";
import type { SimilarityMatrix, WeightedField } from "../analysis/similarity";
import type { ClusterFeature } from "../analysis/similarity";
import { DERIVED_LABELS, FIELD_BY_ID, fieldLabel, schemaValueLabel } from "../data/fields";
import { READING_ICONS, ReadingConfig, statusLabel } from "../analysis/reading";
import type { Store } from "../data/store";
import type { FacetState, Paper } from "../types";

export const VIEW_TYPE_RESEARCH = "tagflow-research-view";

export type TabId = "gaps" | "matrix" | "graph" | "neighbors" | "citations" | "reading" | "time" | "schema";

export interface SimModel {
	matrix: SimilarityMatrix;
	fields: WeightedField[];
}

export interface ClusterInfo {
	byKey: Map<string, number>;
	profile(cluster: number): ClusterFeature[];
	size(cluster: number): number;
}

/** What every tab and panel gets from the view. */
export interface ViewContext {
	app: App;
	plugin: TagFlowPlugin;
	store: Store;
	data(): DataState;
	/** Papers passing the global filter including the scope. */
	filtered(): Paper[];
	/** Papers passing the global filter without the scope (matrix, gaps). */
	filteredNoScope(): Paper[];
	/** Similarity over all loaded papers plus the planned paper (index 0). */
	similarity(): SimModel;
	label(field: string, value: string): string;
	openNote(p: Paper, newLeaf?: boolean, line?: number): void;
	hoverNote(ev: MouseEvent, target: HTMLElement, p: Paper): void;
	switchTab(id: TabId): void;
	openMatrixPreset(presetId: string, filter?: Record<string, FacetState>): void;
	clusters: ClusterInfo | null;
	/** Re-render the detail panel (cluster info changed). */
	refreshDetail(): void;
}

export function valueLabel(state: DataState | null, field: string, value: string): string {
	if (field === "group") return state?.config.groups[value]?.label ?? value;
	const s = schemaValueLabel(field, value);
	if (s) return s;
	if (field === "reading") return statusLabel(value);
	const d = DERIVED_LABELS[field]?.[value];
	if (d) return d;
	return value;
}

export { fieldLabel, FIELD_BY_ID };

export function readingConfig(s: { readDone: string[]; readActive: string[]; readSkip: string[] }): ReadingConfig {
	return { done: s.readDone, active: s.readActive, skip: s.readSkip };
}

export function yearLabel(p: Paper): string {
	if (p.month) return p.month;
	return p.year ? String(p.year) : "o. J.";
}

/** Sets the colour index of a topic (position in the corpus topic order) on an element. */
export function setTopicIdx(el: Element, topics: string[], value: string): void {
	const i = topics.indexOf(value);
	if (i >= 0) (el as HTMLElement | SVGElement).dataset.topicIdx = String(i % 12);
}

/** Topic code chip coloured by topic. */
export function topicChip(parent: HTMLElement, p: Paper): HTMLElement {
	const code = p.topicCode || "–";
	const el = parent.createSpan({ cls: "tf-chip tf-topic-chip", text: code });
	el.dataset.topic = p.topicCode;
	if (p.topicIndex >= 0) el.dataset.topicIdx = String(p.topicIndex % 12);
	el.dataset.axis = p.axisFamily;
	if (!p.included) el.addClass("is-excluded");
	el.setAttr("title", p.topic || "no topic");
	return el;
}

export function button(parent: HTMLElement, text: string, onClick: (ev: MouseEvent) => void, cls = ""): HTMLButtonElement {
	const b = parent.createEl("button", { text, cls: `tf-btn ${cls}`.trim() });
	b.addEventListener("click", onClick);
	return b;
}

export function select(
	parent: HTMLElement,
	options: { value: string; label: string; group?: string }[],
	value: string,
	onChange: (v: string) => void,
	cls = ""
): HTMLSelectElement {
	const s = parent.createEl("select", { cls: `dropdown tf-select ${cls}`.trim() });
	const groups = new Map<string, HTMLElement>();
	for (const o of options) {
		let host: HTMLElement = s;
		if (o.group) {
			host = groups.get(o.group) ?? s.createEl("optgroup", { attr: { label: o.group } });
			groups.set(o.group, host);
		}
		const opt = host.createEl("option", { text: o.label, value: o.value });
		if (o.value === value) opt.selected = true;
	}
	s.addEventListener("change", () => onChange(s.value));
	return s;
}

export function labelled(parent: HTMLElement, text: string): HTMLElement {
	const w = parent.createDiv({ cls: "tf-field" });
	w.createSpan({ cls: "tf-field-label", text });
	return w;
}

export function checkbox(parent: HTMLElement, text: string, value: boolean, onChange: (v: boolean) => void): HTMLInputElement {
	const l = parent.createEl("label", { cls: "tf-check" });
	const c = l.createEl("input", { type: "checkbox" });
	c.checked = value;
	l.appendText(text);
	c.addEventListener("change", () => onChange(c.checked));
	return c;
}

export function slider(
	parent: HTMLElement,
	text: string,
	min: number,
	max: number,
	step: number,
	value: number,
	onChange: (v: number) => void,
	format: (v: number) => string = String
): HTMLInputElement {
	const w = labelled(parent, text);
	const s = w.createEl("input", { type: "range", cls: "slider" });
	s.min = String(min);
	s.max = String(max);
	s.step = String(step);
	s.value = String(value);
	const out = w.createSpan({ cls: "tf-slider-value", text: format(value) });
	s.addEventListener("input", () => out.setText(format(Number(s.value))));
	s.addEventListener("change", () => onChange(Number(s.value)));
	return s;
}

/** Paper line used in lists: short name, key, year, topic chip. Click selects, Ctrl/Cmd-click opens the note. */
export function paperLine(ctx: ViewContext, parent: HTMLElement, p: Paper, extra?: string): HTMLElement {
	const row = parent.createDiv({ cls: "tf-paper-line" });
	if (!p.included) row.addClass("is-excluded");
	if (ctx.store.selected === p.key) row.addClass("is-selected");
	const fav = p.values.favorite?.length > 0;
	const star = row.createSpan({ cls: "tf-fav-star", text: fav ? "★" : "☆" });
	star.toggleClass("is-fav", fav);
	star.setAttr("title", fav ? "Remove from favorites" : "Mark as favorite");
	star.addEventListener("click", (ev) => {
		ev.stopPropagation();
		void ctx.plugin.data.toggleFavorite(p.key);
	});
	topicChip(row, p);
	const st = row.createSpan({ cls: "tf-read-icon", text: p.readStatus ? READING_ICONS[p.readStatus] ?? "•" : "" });
	if (p.readStatus) st.setAttr("title", `${p.readStatus}${p.readStatusDate ? " · " + p.readStatusDate.slice(0, 10) : ""}`);
	const name = row.createSpan({ cls: "tf-paper-name", text: p.shortName });
	name.setAttr("title", p.title);
	row.createSpan({ cls: "tf-paper-key", text: p.key });
	row.createSpan({ cls: "tf-paper-year", text: p.year ? String(p.year) : "" });
	if (extra) row.createSpan({ cls: "tf-paper-extra", text: extra });
	if (!p.note) row.createSpan({ cls: "tf-chip tf-chip-warn", text: "no note" });
	row.addEventListener("click", (ev) => {
		if ((ev.ctrlKey || ev.metaKey) && p.note) ctx.openNote(p, true);
		else ctx.store.select(p.key);
	});
	row.addEventListener("mouseover", (ev) => ctx.hoverNote(ev, row, p));
	return row;
}

export function copyToClipboard(text: string): Promise<void> {
	return navigator.clipboard.writeText(text);
}
