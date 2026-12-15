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
