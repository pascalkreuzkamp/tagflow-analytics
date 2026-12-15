/**
 * AI style screening: a heuristic score per paper for how much its prose
 * resembles LLM-written text. Stored as `ai_screening` in the extraction
 * block; produced by an external script. Pure module.
 */

export const AI_FIELD = "ai";
export const AI_LEVELS = ["high", "medium", "low"];
export const AI_NONE = "none";

export interface AiScreening {
	/** 0..1 */
	score: number;
	/** low | medium | high (or whatever the script wrote). */
	level: string;
	/** Rank within the corpus the script ran on (0..100), null if missing. */
	percentile: number | null;
	words: number | null;
	markers: string[];
	/** Numeric sub-signals, e.g. em_dashes_per_1k. */
	signals: Record<string, number>;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => {
	const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
	return Number.isFinite(n) ? n : null;
};

const SKIP = new Set(["score", "level", "corpus_percentile", "percentile", "words_analyzed", "words", "matched_markers", "markers"]);

/** Level from a score with the script's thresholds (0.30 / 0.55). */
export function levelOf(score: number): string {
	return score >= 0.55 ? "high" : score >= 0.3 ? "medium" : "low";
}

/** Read the block (as written by the script or by TagFlow); null if it has no score. */
export function parseAiScreening(raw: unknown): AiScreening | null {
	if (!isObj(raw)) return null;
	const score = num(raw.score);
	if (score === null) return null;
	const signals: Record<string, number> = {};
	const src = isObj(raw.signals) ? raw.signals : raw;
	for (const [k, v] of Object.entries(src)) {
		const n = num(v);
		if (!SKIP.has(k) && n !== null) signals[k] = n;
	}
	const markers = raw.matched_markers ?? raw.markers;
	return {
		score,
		level: String(raw.level ?? "").trim().toLowerCase() || levelOf(score),
		percentile: num(raw.corpus_percentile ?? raw.percentile),
		words: num(raw.words_analyzed ?? raw.words),
		markers: Array.isArray(markers) ? markers.map((m) => String(m).trim()).filter(Boolean) : [],
		signals,
	};
}

/** Object for the YAML block (compact, stable key order). */
export function aiScreeningToObject(a: AiScreening): Obj {
	const o: Obj = { score: a.score, level: a.level };
	if (a.percentile !== null) o.percentile = a.percentile;
	if (a.words !== null) o.words = a.words;
	if (Object.keys(a.signals).length) o.signals = { ...a.signals };
	if (a.markers.length) o.markers = [...a.markers];
	return o;
}

/**
 * Screening results from a JSON file. Accepts the script output
 * (`{KEY: {score, …}}`) and an extraction file (`papers[].ai_style_signals`).
 */
export function aiScreeningsFromJson(json: unknown): Map<string, AiScreening> {
	const out = new Map<string, AiScreening>();
	if (!isObj(json)) return out;
	if (Array.isArray(json.papers)) {
		for (const p of json.papers) {
			if (!isObj(p)) continue;
			const a = parseAiScreening(p.ai_style_signals ?? p.ai_screening);
			if (a && typeof p.key === "string" && p.key.trim()) out.set(p.key.trim(), a);
		}
		return out;
	}
	for (const [k, v] of Object.entries(json)) {
		const a = parseAiScreening(v);
		if (a) out.set(k.trim(), a);
	}
	return out;
}

export function sameAiScreening(a: AiScreening | null, b: AiScreening | null): boolean {
	return JSON.stringify(a ? aiScreeningToObject(a) : null) === JSON.stringify(b ? aiScreeningToObject(b) : null);
}

/** Display text: "0.30 · medium · P80". */
export function aiLabel(a: AiScreening): string {
	return [a.score.toFixed(2), a.level, a.percentile !== null ? `P${Math.round(a.percentile)}` : ""].filter(Boolean).join(" · ");
}

/** Titles per key from an extraction file (`papers[].extraction.title` or `manifest.title`), for matching. */
export function titlesFromJson(json: unknown): Map<string, string> {
	const out = new Map<string, string>();
	if (!isObj(json) || !Array.isArray(json.papers)) return out;
	for (const p of json.papers) {
		if (!isObj(p) || typeof p.key !== "string") continue;
		const t = (isObj(p.extraction) ? p.extraction.title : undefined) ?? (isObj(p.manifest) ? p.manifest.title : undefined);
		if (typeof t === "string" && t.trim()) out.set(p.key.trim(), t.trim());
	}
	return out;
}

export interface ScreeningTarget {
	key: string;
	title: string;
	/** File names of the note's attachments, e.g. "22F7YEA7.pdf". */
	attachments: string[];
}

const normTitle = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Map the keys of a screening file to the papers of the vault: same Zotero
 * key, else an attachment named after the key (the script reads "<KEY>.pdf",
 * which keeps the old key after a move to another library), else the title.
 */
export function resolveScreeningKeys(
	screenings: Map<string, AiScreening>,
	targets: ScreeningTarget[],
	titles: Map<string, string> = new Map()
): { resolved: Map<string, { ai: AiScreening; from: string }>; unresolved: string[] } {
	const byKey = new Set(targets.map((t) => t.key));
	const byAttachment = new Map<string, string>();
	const byTitle = new Map<string, string>();
	for (const t of targets) {
		for (const a of t.attachments) byAttachment.set(a.replace(/\.[^.]+$/, ""), t.key);
		if (t.title) byTitle.set(normTitle(t.title), t.key);
	}
	const resolved = new Map<string, { ai: AiScreening; from: string }>();
	const unresolved: string[] = [];
	for (const [k, ai] of screenings) {
		const title = titles.get(k);
		const key = byKey.has(k) ? k : byAttachment.get(k) ?? (title ? byTitle.get(normTitle(title)) : undefined);
		if (key && !resolved.has(key)) resolved.set(key, { ai, from: k });
		else unresolved.push(k);
	}
	return { resolved, unresolved };
}
