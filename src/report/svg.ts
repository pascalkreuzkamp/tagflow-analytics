/**
 * Stand-alone SVG charts for blocks and the static export. Colours are fixed
 * values (an exported file has no theme), readable on light and dark notes.
 */
import { Timeline, bucketLabel } from "../analysis/timeline";
import { fieldLabel } from "../data/fields";

type Label = (field: string, value: string) => string;

/** Same hues as the topic palette in styles.css. */
export const TOPIC_COLORS = [
	"hsl(220,78%,52%)",
	"hsl(198,85%,42%)",
	"hsl(250,55%,62%)",
	"hsl(6,75%,52%)",
	"hsl(28,90%,48%)",
	"hsl(345,65%,42%)",
	"hsl(18,55%,60%)",
	"hsl(42,88%,44%)",
	"hsl(150,62%,34%)",
	"hsl(172,65%,36%)",
	"hsl(100,45%,45%)",
	"hsl(0,0%,55%)",
];

export const CATEGORY_COLORS = [
	"hsl(210,60%,50%)",
	"hsl(30,85%,52%)",
	"hsl(140,50%,42%)",
	"hsl(0,65%,55%)",
	"hsl(270,45%,58%)",
	"hsl(20,35%,45%)",
	"hsl(320,55%,62%)",
	"hsl(0,0%,52%)",
	"hsl(60,60%,40%)",
	"hsl(185,60%,42%)",
	"hsl(235,50%,45%)",
	"hsl(95,40%,55%)",
];

const AXIS = "#8a8a8a";

export function xmlEscape(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function seriesColor(field: string, value: string, index: number, topics: string[]): string {
	if (field === "topic") {
		const i = topics.indexOf(value);
		if (i >= 0) return TOPIC_COLORS[i % TOPIC_COLORS.length];
	}
	return CATEGORY_COLORS[index % CATEGORY_COLORS.length];
}

/** Stacked bars per bucket with a legend below. */
export function timelineSvg(t: Timeline, field: string, label: Label, topics: string[]): string {
	const max = Math.max(1, ...t.totals);
	const month = t.buckets.some((b) => /^\d{4}-(\d{2}|xx)$/.test(b));
	const bw = month ? 22 : 44;
	const gap = 6;
	const h = 200;
	const left = 34;
	const top = 16;
	const axisH = month ? 40 : 24;
	const chartW = left + t.buckets.length * (bw + gap) + 10;
	const legendRow = 18;
	const legendCols = Math.max(1, Math.floor(Math.max(chartW, 520) / 260));
	const legendRows = Math.ceil(t.series.length / legendCols);
	const width = Math.max(chartW, 520);
	const height = top + h + axisH + 12 + legendRows * legendRow + 8;
	const y = (v: number) => top + h - (v / max) * h;
	const parts: string[] = [];
	const font = `font-family="sans-serif" font-size="11" fill="${AXIS}"`;
	for (const v of [...new Set([0, Math.ceil(max / 2), max])]) {
		parts.push(`<line x1="${left - 4}" x2="${chartW}" y1="${y(v)}" y2="${y(v)}" stroke="${AXIS}" stroke-opacity="0.3"/>`);
		parts.push(`<text x="${left - 6}" y="${y(v) + 4}" text-anchor="end" ${font}>${v}</text>`);
	}
	t.buckets.forEach((b, bi) => {
		const x = left + bi * (bw + gap);
		let acc = 0;
		t.series.forEach((s, si) => {
			const n = t.counts[si][bi];
			if (!n) return;
			const hgt = Math.max(0.5, y(acc) - y(acc + n));
			parts.push(
				`<rect x="${x}" y="${y(acc + n).toFixed(1)}" width="${bw}" height="${hgt.toFixed(1)}" fill="${seriesColor(field, s, si, topics)}"><title>${xmlEscape(
					`${bucketLabel(b)} · ${label(field, s)}: ${n}`
				)}</title></rect>`
			);
			acc += n;
		});
		if (t.totals[bi]) parts.push(`<text x="${x + bw / 2}" y="${y(t.totals[bi]) - 3}" text-anchor="middle" ${font}>${t.totals[bi]}</text>`);
		const ly = top + h + 14;
		const rot = month ? ` transform="rotate(-40 ${x + bw / 2} ${ly})"` : "";
		parts.push(`<text x="${x + bw / 2}" y="${ly}" text-anchor="${month ? "end" : "middle"}"${rot} ${font}>${xmlEscape(bucketLabel(b))}</text>`);
	});
	const ly0 = top + h + axisH + 12;
	t.series.forEach((s, si) => {
		const lx = 8 + (si % legendCols) * 260;
		const ly = ly0 + Math.floor(si / legendCols) * legendRow;
		const text = label(field, s);
		parts.push(`<rect x="${lx}" y="${ly - 9}" width="10" height="10" rx="2" fill="${seriesColor(field, s, si, topics)}"/>`);
		parts.push(`<text x="${lx + 15}" y="${ly}" ${font}>${xmlEscape(text.length > 38 ? text.slice(0, 37) + "…" : text)}</text>`);
	});
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${xmlEscape(
			`Papers over time by ${fieldLabel(field)}`
		)}">`,
		...parts,
		"</svg>",
	].join("\n");
}
