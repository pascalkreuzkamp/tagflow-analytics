import type { Paper } from "../types";

export type MatrixMode = "abs" | "row" | "col";
export type MatrixSort = "schema" | "total";

export interface MatrixResult {
	rowField: string;
	colField: string;
	rows: string[];
	cols: string[];
	/** Paper keys per cell [row][col]. */
	cells: string[][][];
	counts: number[][];
	/** Papers with the row value (the "n" column), independent of the columns. */
	rowTotals: number[];
	/** Papers with the column value among papers with any shown row value. */
	colTotals: number[];
	/** Papers with any shown row value. */
	total: number;
}

/**
 * Cross table: a paper counts in every cell whose row and column value it
 * has (multi-valued fields count in several cells).
 */
export function crossTab(papers: Paper[], rowField: string, colField: string, rows: string[], cols: string[]): MatrixResult {
	const rowIdx = new Map(rows.map((v, i) => [v, i]));
	const colIdx = new Map(cols.map((v, i) => [v, i]));
	const cells: string[][][] = rows.map(() => cols.map(() => []));
	const rowTotals = rows.map(() => 0);
	const colTotals = cols.map(() => 0);
	let total = 0;
	for (const p of papers) {
		const rs = (p.values[rowField] ?? []).map((v) => rowIdx.get(v)).filter((i): i is number => i !== undefined);
		if (rs.length === 0) continue;
		total++;
		const cs = (p.values[colField] ?? []).map((v) => colIdx.get(v)).filter((i): i is number => i !== undefined);
		for (const r of rs) rowTotals[r]++;
		for (const c of cs) colTotals[c]++;
		for (const r of rs) for (const c of cs) cells[r][c].push(p.key);
	}
	return {
		rowField,
		colField,
		rows,
		cols,
		cells,
		counts: cells.map((row) => row.map((c) => c.length)),
		rowTotals,
		colTotals,
		total,
	};
}

/** Drop rows/columns with total 0 and/or sort them by total (descending, stable). */
export function arrange(m: MatrixResult, opts: { hideEmpty: boolean; sort: MatrixSort }): MatrixResult {
	let ri = m.rows.map((_, i) => i);
	let ci = m.cols.map((_, i) => i);
	if (opts.hideEmpty) {
		ri = ri.filter((i) => m.rowTotals[i] > 0);
		ci = ci.filter((i) => m.colTotals[i] > 0);
	}
	if (opts.sort === "total") {
		ri.sort((a, b) => m.rowTotals[b] - m.rowTotals[a] || a - b);
		ci.sort((a, b) => m.colTotals[b] - m.colTotals[a] || a - b);
	}
	return {
		...m,
		rows: ri.map((i) => m.rows[i]),
		cols: ci.map((i) => m.cols[i]),
		cells: ri.map((r) => ci.map((c) => m.cells[r][c])),
		counts: ri.map((r) => ci.map((c) => m.counts[r][c])),
		rowTotals: ri.map((i) => m.rowTotals[i]),
		colTotals: ci.map((i) => m.colTotals[i]),
	};
}

/** Cell value in the chosen mode: absolute, share of the row n, share of the column n. */
export function cellValue(m: MatrixResult, r: number, c: number, mode: MatrixMode): number {
	const n = m.counts[r][c];
	if (mode === "abs") return n;
	const d = mode === "row" ? m.rowTotals[r] : m.colTotals[c];
	return d > 0 ? n / d : 0;
}

export function formatCell(m: MatrixResult, r: number, c: number, mode: MatrixMode): string {
	if (mode === "abs") return String(m.counts[r][c]);
	return `${Math.round(cellValue(m, r, c, mode) * 100)} %`;
}

export type CellClass = "gap" | "thin" | "filled";

export function cellClass(n: number, thin: number): CellClass {
	if (n === 0) return "gap";
	return n <= thin ? "thin" : "filled";
}

/** 0..1 intensity for the colour scale (sqrt to keep small counts visible). */
export function intensity(m: MatrixResult, r: number, c: number, mode: MatrixMode): number {
	if (mode !== "abs") return cellValue(m, r, c, mode);
	let max = 0;
	for (const row of m.counts) for (const v of row) max = Math.max(max, v);
	return max > 0 ? Math.sqrt(m.counts[r][c] / max) : 0;
}
