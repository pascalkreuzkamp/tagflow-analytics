import { aiLabel } from "../data/aiScreening";
/**
 * Content of a ```tagflow block or of the static export, as plain strings
 * (Markdown, SVG) plus the matrix result for the live heat table. No DOM.
 */
import { GapResult, evaluateGaps } from "../analysis/gaps";
import { Neighbor, Reference, coverageColumns, coverageSymbol, nearestPapers, referenceItem, referenceOf } from "../analysis/neighbors";
import { resolveWeights } from "../analysis/similarity";
import { MatrixResult, arrange, crossTab } from "../analysis/matrix";
import { Timeline, bucketLabel, timeline } from "../analysis/timeline";
import { FIELD_BY_ID, fieldLabel } from "../data/fields";
import { compileQuery } from "../data/query";
import { PLANNED_KEY, filterPapers, orderedValues } from "../data/store";
import { matrixToMarkdown, tableToMarkdown } from "../export";
import type { Corpus, FacetState, Paper, TagflowConfig } from "../types";
import type { BlockSpec } from "./spec";
import { timelineSvg } from "./svg";

export interface ReportData {
	corpus: Corpus;
	config: TagflowConfig;
	projectName: string;
	thinThreshold: number;
}

export type Label = (field: string, value: string) => string;

export interface BlockOutput {
	/** One line: what the block counts. */
	summary: string;
	/** Markdown body (tables, lists). Rendered by Obsidian, so wiki links work. */
	markdown: string;
	/** Set for the matrix view: the live block draws a heat table from it. */
	matrix?: MatrixResult;
	/** Set for the timeline view. */
	svg?: string;
	/** Problems with the block (unknown values, gap ids …). */
	warnings: string[];
}

const GAP_STATUS: Record<string, string> = { open: "open", thin: "thin", covered: "covered", manual: "manual", error: "error" };

/** Wiki link to the paper note, or the short name if the paper has no note. */
export function paperLink(p: Paper): string {
	if (!p.note) return p.shortName;
	const target = p.note.path.replace(/\.md$/, "");
	return `[[${target}|${p.shortName.replace(/[[\]|]/g, " ")}]]`;
}

/** Resolve a value written in a block (value, code, label; any case) to the stored value. */
function resolveValue(field: string, written: string, known: string[], label: Label): string | null {
	if (known.includes(written)) return written;
	const lower = written.toLowerCase();
	return (
		known.find((v) => v.toLowerCase() === lower) ??
		known.find((v) => v.toLowerCase().split(/\s+/)[0] === lower) ??
		known.find((v) => label(field, v).toLowerCase() === lower) ??
		null
	);
}

function knownValues(data: ReportData, field: string): string[] {
	if (field === "group") return Object.keys(data.config.groups);
	return orderedValues(data.corpus.papers, field, data.corpus.order[field]);
}

function resolveFilter(data: ReportData, filter: Record<string, FacetState>, label: Label, warnings: string[]): Record<string, FacetState> {
	const out: Record<string, FacetState> = {};
	for (const [field, st] of Object.entries(filter)) {
		const known = knownValues(data, field);
		const res: FacetState = {};
		for (const [v, s] of Object.entries(st)) {
			const hit = resolveValue(field, v, known, label);
			if (hit === null) warnings.push(`filter: no value "${v}" in ${fieldLabel(field)}`);
			else res[hit] = s;
		}
		out[field] = res;
	}
	return out;
}

/** Papers of a block: base set, facet filter, search, where-condition and gap hits. */
export function blockPapers(spec: BlockSpec, data: ReportData, label: Label, warnings: string[]): Paper[] {
	const base = spec.base === "all" ? data.corpus.papers : data.corpus.papers.filter((p) => p.included);
	let papers = filterPapers(base, { facets: resolveFilter(data, spec.filter, label, warnings), modes: {}, search: spec.search }, null);
	if (spec.where) {
		try {
			papers = papers.filter(compileQuery(spec.where, data.config.groups));
		} catch (e) {
			warnings.push(`where: ${e instanceof Error ? e.message : String(e)}`);
		}
	}
	if (spec.view === "papers" && spec.gaps.length) {
		const keys = new Set<string>();
		for (const r of gapResults(spec, data, papers, warnings)) for (const p of r.gap.query ? r.hits : r.listed) keys.add(p.key);
		papers = papers.filter((p) => keys.has(p.key));
	}
	return papers;
}

function gapResults(spec: BlockSpec, data: ReportData, papers: Paper[], warnings: string[]): GapResult[] {
	let gaps = data.config.gaps;
	if (spec.gaps.length) {
		const want = spec.gaps.map((g) => g.toLowerCase());
		gaps = gaps.filter((g) => want.includes(g.id.toLowerCase()));
		for (const id of spec.gaps) if (!data.config.gaps.some((g) => g.id.toLowerCase() === id.toLowerCase())) warnings.push(`gap "${id}" not found`);
	}
	return evaluateGaps(gaps, papers, data.config.groups, data.corpus.byKey);
}

function sortPapers(papers: Paper[], order: BlockSpec["order"]): Paper[] {
	const author = (p: Paper) => (p.note?.creators[0] ?? p.shortName).toLowerCase();
	const by: Record<BlockSpec["order"], (a: Paper, b: Paper) => number> = {
		year: (a, b) => (b.year ?? 0) - (a.year ?? 0) || a.shortName.localeCompare(b.shortName),
		title: (a, b) => a.title.localeCompare(b.title),
		author: (a, b) => author(a).localeCompare(author(b)) || (a.year ?? 0) - (b.year ?? 0),
		key: (a, b) => a.key.localeCompare(b.key),
		ai: (a, b) => (b.ai?.score ?? -1) - (a.ai?.score ?? -1) || a.shortName.localeCompare(b.shortName),
	};
	return [...papers].sort(by[order]);
}

function cell(p: Paper, col: string, label: Label): string {
	switch (col) {
		case "title":
			return p.title;
		case "year":
			return p.year === null ? "" : String(p.year);
		case "topic":
			return p.topicCode || p.topic;
		case "authors": {
			const c = p.note?.creators ?? [];
			return c.length > 2 ? `${c[0]} et al.` : c.join(", ");
		}
		case "venue":
			return p.venue || p.note?.publication || "";
		case "key":
			return p.key;
		case "reading":
			return p.readStatus ?? "";
		case "ai":
			return p.ai ? aiLabel(p.ai) : "";
		default: {
			const vals = p.values[col]?.length ? p.values[col] : p.raw[col] ?? [];
			return vals.length ? vals.map((v) => label(col, v)).join(", ") : p.text[col] ?? "";
		}
	}
}

function columnTitle(col: string): string {
	const t: Record<string, string> = { title: "Title", year: "Year", topic: "Topic", authors: "Authors", venue: "Venue", key: "Key", reading: "Reading", ai: "AI style" };
	return t[col] ?? fieldLabel(col);
}

export function papersMarkdown(papers: Paper[], columns: string[], label: Label): string {
	return tableToMarkdown(
		["Paper", ...columns.map(columnTitle)],
		papers.map((p) => [paperLink(p), ...columns.map((c) => cell(p, c, label))])
	);
}

export function gapsMarkdown(results: GapResult[], baseN: number, withLists: boolean): string {
	const rows = results.map((r) => [
		r.gap.id,
		r.gap.title,
		GAP_STATUS[r.status] ?? r.status,
		r.gap.query ? `${r.hits.length} / ${baseN}` : r.listed.length ? `${r.listed.length} listed` : "–",
		r.context ? String(r.context.length) : "",
	]);
	let md = tableToMarkdown(["ID", "Gap", "Status", "Hits", "Adjacent"], rows);
	if (!withLists) return md;
	for (const r of results) {
		const papers = r.gap.query ? r.hits : r.listed;
		md += `\n**${r.gap.id} ${r.gap.title}**`;
		if (r.gap.question) md += ` — ${r.gap.question}`;
		md += "\n\n";
		if (r.error) md += `> [!warning] ${r.error}\n\n`;
		md += papers.length ? sortPapers(papers, "year").map((p) => `- ${paperLink(p)}${p.year ? ` (${p.year})` : ""}`).join("\n") + "\n" : "- no papers\n";
	}
	return md;
}

export function timelineMarkdown(t: Timeline, field: string, label: Label): string {
	return tableToMarkdown(
		[fieldLabel(field), ...t.buckets.map(bucketLabel), "Total"],
		[
			...t.series.map((s, si) => [label(field, s), ...t.counts[si].map(String), String(t.counts[si].reduce((a, b) => a + b, 0))]),
			["Papers", ...t.totals.map(String), String(t.totals.reduce((a, b) => a + b, 0))],
		]
	);
}

/** Comparison table: the reference row, then the neighbours with similarity and ✓ / ◐ / ✗ per profile field. */
export function neighborsMarkdown(ref: Reference, nb: Neighbor[], label: Label): string {
	const cols = coverageColumns(ref);
	const short = (c: string) => FIELD_BY_ID.get(c)?.short ?? c;
	const refName = ref.paper ? paperLink(ref.paper) : ref.label;
	const rows = [
		["★", `**${refName}**`, "", ...cols.map((c) => (ref.profile[c] ?? []).map((v) => label(c, v)).join(", "))],
		...nb.map((n, i) => [String(i + 1), paperLink(n.paper), n.sim.toFixed(2), ...cols.map((c) => coverageSymbol(ref, n.paper, c))]),
	];
	return tableToMarkdown(["#", "Paper", "Sim.", ...cols.map(short)], rows);
}

/** Reference of a block: "planned" or a paper key (any case). */
function blockReference(spec: BlockSpec, data: ReportData): string | null {
	const want = spec.reference.trim();
	if (!want || want.toLowerCase() === "planned") return PLANNED_KEY;
	if (data.corpus.byKey.has(want)) return want;
	return data.corpus.papers.find((p) => p.key.toLowerCase() === want.toLowerCase())?.key ?? null;
}

export function timelineOf(spec: Pick<BlockSpec, "by" | "grain" | "from" | "maxSeries">, papers: Paper[], data: ReportData): Timeline {
	let order = orderedValues(papers, spec.by, data.corpus.order[spec.by]);
	if (spec.maxSeries > 0 && order.length > spec.maxSeries) {
		const freq = new Map<string, number>();
		for (const p of papers) for (const v of p.values[spec.by] ?? []) freq.set(v, (freq.get(v) ?? 0) + 1);
		const top = new Set([...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, spec.maxSeries).map(([v]) => v));
		order = order.filter((v) => top.has(v));
	}
	return timeline(papers, spec.by, order, spec.grain, spec.from ?? undefined);
}

export function matrixOf(spec: BlockSpec, papers: Paper[], data: ReportData, warnings: string[]): MatrixResult | null {
	let rows = { field: spec.rows, values: undefined as string[] | undefined };
	let cols = { field: spec.cols, values: undefined as string[] | undefined };
	let filtered = papers;
	if (spec.preset) {
		const p = data.config.matrix_presets.find((x) => x.id === spec.preset || x.label === spec.preset);
		if (!p) {
			warnings.push(`matrix preset "${spec.preset}" not found (${data.config.matrix_presets.map((x) => x.id).join(", ")})`);
			return null;
		}
		rows = { field: spec.rows || p.rows.field, values: spec.rows ? undefined : p.rows.values };
		cols = { field: spec.cols || p.cols.field, values: spec.cols ? undefined : p.cols.values };
		if (p.filter) filtered = filterPapers(papers, { facets: p.filter, modes: {}, search: "" }, null);
	}
	const axis = (a: { field: string; values?: string[] }) => {
		const all = knownValues(data, a.field);
		return a.values ? a.values.filter((v) => all.includes(v) || data.corpus.order[a.field]?.includes(v)) : all;
	};
	const m = crossTab(filtered, rows.field, cols.field, axis(rows), axis(cols));
	return arrange(m, { hideEmpty: spec.hideEmpty, sort: spec.sort });
}

/** Everything a block shows. */
export function renderBlock(spec: BlockSpec, data: ReportData, label: Label): BlockOutput {
	const warnings: string[] = [];
	const papers = blockPapers(spec, data, label, warnings);
	const what = spec.base === "all" ? "loaded papers" : "included papers";
	const out: BlockOutput = { summary: "", markdown: "", warnings };
	switch (spec.view) {
		case "matrix": {
			const m = matrixOf(spec, papers, data, warnings);
			out.summary = `${papers.length} ${what}${m ? ` · ${m.total} with a row value` : ""}`;
			if (m) {
				out.matrix = m;
				out.markdown = matrixToMarkdown(m, label, spec.mode, `${fieldLabel(m.rowField)} × ${fieldLabel(m.colField)}`);
			}
			break;
		}
		case "gaps": {
			const results = gapResults(spec, data, papers, warnings);
			out.summary = `${results.length} gaps · base set ${papers.length} ${what}`;
			out.markdown = gapsMarkdown(results, papers.length, spec.list);
			break;
		}
		case "papers": {
			const sorted = sortPapers(papers, spec.order);
			const shown = spec.limit > 0 ? sorted.slice(0, spec.limit) : sorted;
			out.summary = `${papers.length} ${what}${shown.length < sorted.length ? ` · first ${shown.length} shown` : ""}`;
			out.markdown = shown.length ? papersMarkdown(shown, spec.columns, label) : "_No papers match._\n";
			break;
		}
		case "neighbors": {
			const key = blockReference(spec, data);
			const fields = resolveWeights(data.config.similarity.weights);
			const ref = key ? referenceOf(key, data.corpus, data.config.planned_paper) : null;
			const item = key ? referenceItem(key, data.corpus, data.config.planned_paper, fields) : null;
			if (!ref || !item) {
				warnings.push(`reference: no paper "${spec.reference}" (use planned or a Zotero key)`);
				out.summary = `${papers.length} ${what}`;
				break;
			}
			const nb = nearestPapers(item, papers, fields, spec.k);
			out.summary = `${nb.length} nearest of ${papers.length} ${what} to ${ref.label} · weighted Jaccard over ${fields.map((f) => FIELD_BY_ID.get(f.field)?.short ?? f.field).join(", ")}`;
			out.markdown = nb.length ? neighborsMarkdown(ref, nb, label) : "_No similar papers._\n";
			break;
		}
		case "timeline": {
			const t = timelineOf(spec, papers, data);
			out.summary = `${papers.length} ${what} · ${t.undated} undated${spec.from ? ` · from ${spec.from}` : ""}`;
			if (t.buckets.length) {
				out.svg = timelineSvg(t, spec.by, label, data.corpus.order.topic ?? []);
				out.markdown = timelineMarkdown(t, spec.by, label);
			} else out.markdown = "_No dated papers match._\n";
			break;
		}
	}
	if (spec.caption) out.summary = `${spec.caption} · ${out.summary}`;
	return out;
}
