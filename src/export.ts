import { MatrixMode, MatrixResult, formatCell } from "./analysis/matrix";

type Label = (field: string, value: string) => string;

function mdEscape(s: string): string {
	return s.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function csvEscape(s: string): string {
	return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Matrix as a Markdown table, layout like tables 3.2 and 3.3 of the Mapping Review. */
export function matrixToMarkdown(m: MatrixResult, label: Label, mode: MatrixMode, corner: string, withTotals = true): string {
	const head = [corner, ...(withTotals ? ["n"] : []), ...m.cols.map((c) => label(m.colField, c))];
	const align = ["---", ...(withTotals ? ["---:"] : []), ...m.cols.map(() => "---:")];
	const lines = [`| ${head.map(mdEscape).join(" | ")} |`, `| ${align.join(" | ")} |`];
	m.rows.forEach((r, i) => {
		const cells = m.cols.map((_, j) => formatCell(m, i, j, mode));
		lines.push(`| ${[label(m.rowField, r), ...(withTotals ? [String(m.rowTotals[i])] : []), ...cells].map(mdEscape).join(" | ")} |`);
	});
	if (withTotals) {
		lines.push(`| ${["**Total**", `**${m.total}**`, ...m.colTotals.map((t) => `**${t}**`)].join(" | ")} |`);
	}
	return lines.join("\n") + "\n";
}

export function matrixToCsv(m: MatrixResult, label: Label, corner: string): string {
	const rows: string[][] = [[corner, "n", ...m.cols.map((c) => label(m.colField, c))]];
	m.rows.forEach((r, i) => rows.push([label(m.rowField, r), String(m.rowTotals[i]), ...m.counts[i].map(String)]));
	rows.push(["Total", String(m.total), ...m.colTotals.map(String)]);
	return rows.map((r) => r.map(csvEscape).join(",")).join("\n") + "\n";
}

/** Generic table (neighbours comparison, paper list). */
export function tableToMarkdown(header: string[], rows: string[][]): string {
	return [
		`| ${header.map(mdEscape).join(" | ")} |`,
		`| ${header.map(() => "---").join(" | ")} |`,
		...rows.map((r) => `| ${r.map(mdEscape).join(" | ")} |`),
	].join("\n") + "\n";
}
