/**
 * Reading status from the Zotero plugin "Reading List+": stored in the
 * Zotero Extra field as "Read_Status: <name>" and "Read_Status_Date: <ISO>".
 * ZotFlow brings it into the note frontmatter (as `extra` or `read_status`).
 */
import type { Paper } from "../types";

/** Default statuses of Reading List+ in its order, plus the older "Not Reading". */
export const READING_STATUSES = ["New", "To Read", "Queued", "Skimmed", "To Summarize", "Reading", "Read", "Not Reading"];

export const READING_ICONS: Record<string, string> = {
	New: "⭐",
	"To Read": "📙",
	Queued: "🧾",
	Skimmed: "👀",
	"To Summarize": "📝",
	Reading: "📖",
	Read: "📗",
	"Not Reading": "📕",
};

/** Facet value for papers without a status. */
export const NO_STATUS = "ohne Status";

export type ReadingState = "done" | "active" | "open" | "skip";

export const STATE_LABELS: Record<ReadingState, string> = {
	done: "gelesen",
	active: "in Arbeit",
	open: "offen",
	skip: "nicht lesen",
};

export interface ReadingConfig {
	done: string[];
	active: string[];
	skip: string[];
}

export const DEFAULT_READING_CONFIG: ReadingConfig = {
	done: ["Read"],
	active: ["Reading", "Skimmed", "To Summarize"],
	skip: ["Not Reading"],
};

function escapeRegExp(s: string) {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Value of "<field>: value" in a Zotero Extra string (first match), or null. */
export function extraValue(extra: string, field: string): string | null {
	const m = new RegExp(`^${escapeRegExp(field)}:(.+)$`, "im").exec(extra);
	return m ? m[1].trim() || null : null;
}

/** Status and date from frontmatter: explicit keys first, then the Extra field. */
export function readStatusFromFrontmatter(fm: Record<string, unknown>, field = "Read_Status"): { status: string | null; date: string | null } {
	const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v).trim());
	const snake = field.toLowerCase();
	const status = str(fm[snake]) || str(fm[field]) || str(fm.readStatus);
	const date = str(fm[`${snake}_date`]) || str(fm[`${field}_Date`]) || str(fm.readStatusDate);
	const extra = str(fm.extra);
	return {
		status: status || (extra ? extraValue(extra, field) : null) || null,
		date: date || (extra ? extraValue(extra, `${field}_Date`) : null) || null,
	};
}

export function readingState(p: Paper, cfg: ReadingConfig): ReadingState {
	const s = p.readStatus;
	if (!s) return "open";
	if (cfg.done.includes(s)) return "done";
	if (cfg.active.includes(s)) return "active";
	if (cfg.skip.includes(s)) return "skip";
	return "open";
}

export function statusLabel(status: string): string {
	if (status === NO_STATUS) return "– ohne Status";
	const icon = READING_ICONS[status];
	return icon ? `${icon} ${status}` : status;
}

export interface ReadingCounts {
	done: number;
	active: number;
	open: number;
	skip: number;
	total: number;
}

export function countStates(papers: Paper[], cfg: ReadingConfig): ReadingCounts {
	const c: ReadingCounts = { done: 0, active: 0, open: 0, skip: 0, total: papers.length };
	for (const p of papers) c[readingState(p, cfg)]++;
	return c;
}

export interface Suggestion {
	paper: Paper;
	score: number;
	sim: number;
	gaps: string[];
	citations: number;
	reasons: string[];
}

/**
 * Rank unread papers: similarity to the reference (planned paper), role in
 * research gaps (hits, adjacent papers, papers named in the review) and
 * citations inside the corpus. Weights sum to 1.
 */
export function suggestReading(
	papers: Paper[],
	cfg: ReadingConfig,
	sim: (key: string) => number,
	gapsOf: (key: string) => string[],
	citations: Record<string, number> | null,
	limit = 25
): Suggestion[] {
	const open = papers.filter((p) => p.included && readingState(p, cfg) === "open");
	const maxSim = Math.max(1e-9, ...open.map((p) => sim(p.key)));
	const maxCit = Math.max(1, ...open.map((p) => citations?.[p.key] ?? 0));
	const out = open.map((p) => {
		const s = sim(p.key);
		const g = gapsOf(p.key);
		const c = citations?.[p.key] ?? 0;
		const score =
			0.55 * (s / maxSim) + 0.3 * Math.min(1, g.length / 2) + (citations ? 0.15 * (Math.log1p(c) / Math.log1p(maxCit)) : 0);
		const reasons: string[] = [];
		if (s > 0) reasons.push(`Ähnlichkeit ${s.toFixed(2)}`);
		if (g.length) reasons.push(`Lücken: ${g.join(", ")}`);
		if (c) reasons.push(`${c}× im Korpus zitiert`);
		if (p.readStatus) reasons.push(`Status: ${p.readStatus}`);
		return { paper: p, score, sim: s, gaps: g, citations: c, reasons };
	});
	out.sort((a, b) => b.score - a.score || a.paper.key.localeCompare(b.paper.key));
	return out.slice(0, limit);
}
