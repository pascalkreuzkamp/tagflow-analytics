/**
 * Static export of a project: Markdown notes and SVG files written to
 * Projekte/<project>/Export/. A snapshot; live views are ```tagflow blocks.
 */
import { evaluateGaps } from "../analysis/gaps";
import { fieldLabel } from "../data/fields";
import { matrixToMarkdown } from "../export";
import { Label, ReportData, gapsMarkdown, matrixOf, papersMarkdown, timelineMarkdown, timelineOf } from "./render";
import { parseBlockSpec } from "./spec";
import { timelineSvg } from "./svg";

export interface ExportFile {
	/** File name inside the export folder. */
	name: string;
	content: string;
}

export const EXPORT_FOLDER = "Export";

export function fileSlug(s: string): string {
	return s.replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim() || "export";
}

export function buildStaticExport(data: ReportData, label: Label, today: string): ExportFile[] {
	const papers = data.corpus.papers.filter((p) => p.included);
	const extracted = papers.filter((p) => p.extracted).length;
	const files: ExportFile[] = [];
	const front = (title: string) => `---\ntagflow-export: ${today}\nproject: "${data.projectName.replace(/"/g, "'")}"\n---\n\n# ${title}\n\n`;
	const stamp = `Exported from TagFlow Research on ${today}: ${papers.length} included papers, ${extracted} with extraction. This is a snapshot; for views that update, use a \`tagflow\` code block.\n\n`;

	// Timeline per year by topic (SVG + table).
	const spec = parseBlockSpec({ view: "timeline", by: "topic", grain: "year" }).spec;
	const t = timelineOf(spec, papers, data);
	const timelineName = "Timeline by topic.svg";
	if (t.buckets.length) files.push({ name: timelineName, content: timelineSvg(t, "topic", label, data.corpus.order.topic ?? []) + "\n" });

	let md = front(`${data.projectName} — overview`) + stamp;
	md += "## Gaps\n\n";
	const gaps = evaluateGaps(data.config.gaps, papers, data.config.groups, data.corpus.byKey);
	md += gaps.length ? gapsMarkdown(gaps, papers.length, true) : "_No gaps defined._\n";
	md += "\n## Matrices\n\n";
	for (const p of data.config.matrix_presets) {
		const warnings: string[] = [];
		const m = matrixOf(parseBlockSpec({ view: "matrix", preset: p.id }).spec, papers, data, warnings);
		if (!m) continue;
		md += `### ${p.label}\n\n${matrixToMarkdown(m, label, "abs", `${fieldLabel(m.rowField)} × ${fieldLabel(m.colField)}`)}\n`;
	}
	if (!data.config.matrix_presets.length) md += "_No matrix presets defined._\n";
	md += "\n## Papers over time\n\n";
	if (t.buckets.length) md += `![[${timelineName}]]\n\n${timelineMarkdown(t, "topic", label)}`;
	else md += "_No dated papers._\n";
	md += `\nAll papers: [[Papers]]\n`;
	files.push({ name: "Overview.md", content: md });

	const list = [...papers].sort((a, b) => (a.topicCode || a.topic).localeCompare(b.topicCode || b.topic) || (b.year ?? 0) - (a.year ?? 0));
	files.push({
		name: "Papers.md",
		content: front(`${data.projectName} — papers`) + stamp + papersMarkdown(list, ["year", "topic", "authors", "title"], label),
	});
	return files;
}
