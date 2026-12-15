/**
 * Citation data of a project: the stored reference lists (citations.json,
 * written by the plugin) and what is derived from them against the library:
 * edges between loaded papers, matched reference lists and snowballing
 * candidates. Pure module.
 */
import type { NoteMeta } from "../types";

/** A cited or citing work as delivered by Semantic Scholar or OpenAlex. */
export interface Work {
	s2?: string;
	oa?: string;
	doi?: string;
	arxiv?: string;
	title: string;
	year?: number;
	/** "Lastname et al." */
	authors?: string;
	venue?: string;
}

export interface PaperCitations {
	/** ISO date of the fetch. */
	fetched: string;
	/** How the paper was found, e.g. "s2:doi", "s2:title", "openalex:doi". */
	via: string;
	s2?: string;
	oa?: string;
	refs: Work[];
	citedBy: Work[];
}

export interface CitationStore {
	version: 2;
	generated: string;
	papers: Record<string, PaperCitations>;
	/** Keys that could not be resolved, with the date of the last attempt. */
	unresolved: Record<string, string>;
	/** Ids of dismissed snowballing candidates (see workId). */
	ignored: string[];
}

export interface CitationEdge {
	from: string;
	to: string;
	via: string;
}

/** A reference or citing work with the library paper it matches, if any. */
export interface MatchedWork {
	work: Work;
	/** Zotero key of the matching note in the library, else null. */
	key: string | null;
}

export interface Citations {
	generated: string;
	/** Edges between loaded papers (corpus and context). */
	edges: CitationEdge[];
	unresolved: string[];
	/** Number of citations each paper receives from inside the corpus. */
	inCorpusCitations: Record<string, number>;
	/** Full reference lists and citing works per paper (empty for the old format). */
	refs: Map<string, MatchedWork[]>;
	citedBy: Map<string, MatchedWork[]>;
	/** Number of papers with fetched data. */
	fetched: number;
}

export function emptyStore(): CitationStore {
	return { version: 2, generated: "", papers: {}, unresolved: {}, ignored: [] };
}

// ------------------------------------------------------------ identifiers

export function normTitle(t: string | undefined | null): string {
	if (!t) return "";
	return t
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

export function normDoi(d: string | undefined | null): string {
	if (!d) return "";
	return d
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\/(dx\.)?doi\.org\//, "")
		.replace(/^doi:\s*/, "");
}

const ARXIV_RE = /(\d{4}\.\d{4,5})(v\d+)?/;

/** arXiv id from a URL, DOI or venue string ("" if none). */
export function arxivOf(...texts: (string | undefined | null)[]): string {
	for (const t of texts) {
		if (!t) continue;
		const low = t.toLowerCase();
		if (low.startsWith("10.48550/arxiv.")) return low.slice("10.48550/arxiv.".length).replace(/v\d+$/, "");
		if (low.includes("arxiv")) {
			const m = ARXIV_RE.exec(low);
			if (m) return m[1];
		}
	}
	return "";
}

/** Stable id of a work: S2 id, else DOI, arXiv or normalised title. */
export function workId(w: Work): string {
	if (w.s2) return `s2:${w.s2}`;
	const d = normDoi(w.doi);
	if (d) return `doi:${d}`;
	if (w.arxiv) return `arxiv:${w.arxiv}`;
	return `t:${normTitle(w.title)}`;
}

/** Identifiers of a library note, as used for matching. */
export interface LibraryEntry {
	key: string;
	doi: string;
	arxiv: string;
	title: string;
	s2?: string;
}

export function libraryEntry(m: NoteMeta): LibraryEntry {
	const doi = normDoi(m.doi);
	return { key: m.zoteroKey, doi, arxiv: arxivOf(doi, m.url, m.publication), title: m.title };
}

/** Lookup of library papers by S2 id, DOI, arXiv id and title. */
export class LibraryIndex {
	private bySid = new Map<string, string>();
	private byDoi = new Map<string, string>();
	private byArxiv = new Map<string, string>();
	private byTitle = new Map<string, string>();

	constructor(entries: LibraryEntry[]) {
		for (const e of entries) this.add(e);
	}

	add(e: LibraryEntry) {
		if (e.s2) this.bySid.set(e.s2, e.key);
		if (e.doi) this.byDoi.set(e.doi, e.key);
		if (e.arxiv) this.byArxiv.set(e.arxiv, e.key);
		const t = normTitle(e.title);
		if (t.length > 15 && !this.byTitle.has(t)) this.byTitle.set(t, e.key);
	}

	match(w: Work): string | null {
		if (w.s2 && this.bySid.has(w.s2)) return this.bySid.get(w.s2) ?? null;
		const d = normDoi(w.doi);
		if (d && this.byDoi.has(d)) return this.byDoi.get(d) ?? null;
		const a = w.arxiv || arxivOf(d);
		if (a && this.byArxiv.has(a)) return this.byArxiv.get(a) ?? null;
		const t = normTitle(w.title);
		if (t.length > 15 && this.byTitle.has(t)) return this.byTitle.get(t) ?? null;
		return null;
	}
}

// ------------------------------------------------------------ file

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const s = (v: unknown) => (typeof v === "string" ? v : "");

function parseWork(v: unknown): Work | null {
	if (!isObj(v)) return null;
	const w: Work = { title: s(v.title) };
	for (const k of ["s2", "oa", "doi", "arxiv", "authors", "venue"] as const) if (s(v[k])) w[k] = s(v[k]);
	if (typeof v.year === "number") w.year = v.year;
	return w.title || w.s2 || w.doi ? w : null;
}

const works = (v: unknown) => (Array.isArray(v) ? v.map(parseWork).filter((w): w is Work => !!w) : []);

export interface ParsedCitationFile {
	store: CitationStore | null;
	/** Edges of the old format (written by the former Python script, before 3.0). */
	legacyEdges: CitationEdge[] | null;
	generated: string;
	errors: string[];
}

export function parseCitationFile(text: string): ParsedCitationFile {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (e) {
		return { store: null, legacyEdges: null, generated: "", errors: [`citations.json: ${e instanceof Error ? e.message : String(e)}`] };
	}
	if (!isObj(raw)) return { store: null, legacyEdges: null, generated: "", errors: ["citations.json: not an object"] };
	if (raw.version === 2 && isObj(raw.papers)) {
		const store = emptyStore();
		store.generated = s(raw.generated);
		for (const [k, v] of Object.entries(raw.papers)) {
			if (!isObj(v)) continue;
			store.papers[k] = { fetched: s(v.fetched), via: s(v.via), refs: works(v.refs), citedBy: works(v.citedBy) };
			if (s(v.s2)) store.papers[k].s2 = s(v.s2);
			if (s(v.oa)) store.papers[k].oa = s(v.oa);
		}
		if (isObj(raw.unresolved)) for (const [k, v] of Object.entries(raw.unresolved)) store.unresolved[k] = s(v);
		if (Array.isArray(raw.ignored)) store.ignored = raw.ignored.filter((x): x is string => typeof x === "string");
		return { store, legacyEdges: null, generated: store.generated, errors: [] };
	}
	if (Array.isArray(raw.edges)) {
		const edges: CitationEdge[] = [];
		for (const e of raw.edges) {
			if (!isObj(e) || typeof e.from !== "string" || typeof e.to !== "string" || e.from === e.to) continue;
			edges.push({ from: e.from, to: e.to, via: s(e.via) });
		}
		return { store: null, legacyEdges: edges, generated: s(raw.generated), errors: [] };
	}
	return { store: null, legacyEdges: null, generated: "", errors: ["citations.json: no edges list"] };
}

export function serializeStore(store: CitationStore): string {
	return JSON.stringify(store);
}

// ------------------------------------------------------------ derived

/**
 * Edges between loaded papers plus matched reference lists. `loaded` are the
 * keys of the papers in the corpus (and context); `index` covers the whole library.
 */
export function deriveCitations(file: ParsedCitationFile, index: LibraryIndex, loaded: Set<string>, included: Set<string>): Citations {
	const edges: CitationEdge[] = [];
	const seen = new Set<string>();
	const add = (from: string, to: string, via: string) => {
		if (from === to || !loaded.has(from) || !loaded.has(to)) return;
		const id = `${from}>${to}`;
		if (seen.has(id)) return;
		seen.add(id);
		edges.push({ from, to, via });
	};
	const refs = new Map<string, MatchedWork[]>();
	const citedBy = new Map<string, MatchedWork[]>();
	let fetched = 0;
	const unresolved: string[] = [];
	if (file.store) {
		for (const [key, pc] of Object.entries(file.store.papers)) {
			fetched++;
			const r = pc.refs.map((w) => ({ work: w, key: index.match(w) }));
			const c = pc.citedBy.map((w) => ({ work: w, key: index.match(w) }));
			refs.set(key, r);
			citedBy.set(key, c);
			for (const m of r) if (m.key) add(key, m.key, pc.via.split(":")[0]);
			for (const m of c) if (m.key) add(m.key, key, pc.via.split(":")[0]);
		}
		unresolved.push(...Object.keys(file.store.unresolved).filter((k) => !file.store?.papers[k]));
	} else if (file.legacyEdges) {
		for (const e of file.legacyEdges) add(e.from, e.to, e.via);
	}
	const inCorpusCitations: Record<string, number> = {};
	for (const e of edges) if (included.has(e.from)) inCorpusCitations[e.to] = (inCorpusCitations[e.to] ?? 0) + 1;
	return { generated: file.generated, edges, unresolved, inCorpusCitations, refs, citedBy, fetched };
}

export interface Candidate {
	id: string;
	work: Work;
	/** Corpus papers that cite it (backward) or that it cites (forward). */
	keys: string[];
	ignored: boolean;
}

/**
 * Snowballing candidates: works outside the library that are cited by
 * (backward) or cite (forward) papers of `base`, most connections first.
 */
export function snowballCandidates(
	cit: Citations,
	base: Set<string>,
	direction: "backward" | "forward",
	ignored: Set<string>,
	hide: Set<string> = new Set()
): Candidate[] {
	const lists = direction === "backward" ? cit.refs : cit.citedBy;
	const byId = new Map<string, Candidate>();
	const alias = new Map<string, string>();
	const ids = (w: Work) => {
		const out = [workId(w)];
		const d = normDoi(w.doi);
		if (d) out.push(`doi:${d}`);
		if (w.arxiv) out.push(`arxiv:${w.arxiv}`);
		const t = normTitle(w.title);
		if (t.length > 15) out.push(`t:${t}`);
		return out;
	};
	for (const [key, list] of lists) {
		if (!base.has(key)) continue;
		for (const m of list) {
			if (m.key) continue;
			const all = ids(m.work);
			if (all.some((i) => hide.has(i))) continue;
			const known = all.map((i) => alias.get(i)).find((x): x is string => !!x);
			let c = known ? byId.get(known) : undefined;
			if (!c) {
				c = { id: all[0], work: m.work, keys: [], ignored: all.some((i) => ignored.has(i)) };
				byId.set(c.id, c);
			} else if (!c.work.s2 && m.work.s2) {
				c.work = { ...m.work, ...c.work, s2: m.work.s2 };
			}
			for (const i of all) alias.set(i, c.id);
			if (!c.keys.includes(key)) c.keys.push(key);
		}
	}
	return [...byId.values()].sort((a, b) => b.keys.length - a.keys.length || (b.work.year ?? 0) - (a.work.year ?? 0) || a.work.title.localeCompare(b.work.title));
}
