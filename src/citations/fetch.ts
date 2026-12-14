/**
 * Fetch reference lists and citing works from Semantic Scholar (batch API,
 * title match as fallback) and OpenAlex (when Semantic Scholar has no
 * reference list). Network access goes through the injected `http`, so the
 * module stays testable; the plugin passes Obsidian's requestUrl.
 */
import { PaperCitations, Work, arxivOf, normDoi, normTitle } from "./model";

export interface HttpRequest {
	url: string;
	method?: "GET" | "POST";
	body?: string;
	headers?: Record<string, string>;
}
export interface HttpResponse {
	status: number;
	json: unknown;
}
export type Http = (req: HttpRequest) => Promise<HttpResponse>;

export interface FetchTarget {
	key: string;
	doi: string;
	arxiv: string;
	title: string;
}

export interface FetchOptions {
	s2Key?: string;
	openAlexKey?: string;
	/** Also fetch the works citing each paper (forward snowballing). */
	citedBy?: boolean;
	today: string;
	sleep?: (ms: number) => Promise<void>;
	onProgress?: (message: string) => void;
	/** Stop between requests when this returns true. */
	cancelled?: () => boolean;
}

export interface FetchResult {
	papers: Record<string, PaperCitations>;
	unresolved: string[];
	requests: number;
}

export const S2 = "https://api.semanticscholar.org/graph/v1";
export const OPENALEX = "https://api.openalex.org";
const WORK_FIELDS = ["paperId", "externalIds", "title", "year", "authors", "venue"];
const nested = (p: string) => WORK_FIELDS.map((f) => `${p}.${f}`).join(",");

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

function authorsLabel(list: unknown, nameOf: (a: Obj) => string): string | undefined {
	if (!Array.isArray(list) || !list.length) return undefined;
	const first = isObj(list[0]) ? nameOf(list[0]) : "";
	const last = first.trim().split(/\s+/).pop() ?? "";
	if (!last) return undefined;
	return list.length > 1 ? `${last} et al.` : last;
}

/** Work from a Semantic Scholar paper object. */
export function workFromS2(p: unknown): Work | null {
	if (!isObj(p)) return null;
	const ext = isObj(p.externalIds) ? p.externalIds : {};
	const w: Work = { title: str(p.title) };
	if (str(p.paperId)) w.s2 = str(p.paperId);
	const doi = normDoi(str(ext.DOI));
	if (doi) w.doi = doi;
	const ax = str(ext.ArXiv) || arxivOf(doi);
	if (ax) w.arxiv = ax;
	if (typeof p.year === "number") w.year = p.year;
	const a = authorsLabel(p.authors, (x) => str(x.name));
	if (a) w.authors = a;
	if (str(p.venue)) w.venue = str(p.venue);
	return w.title || w.s2 ? w : null;
}

/** Work from an OpenAlex work object. */
export function workFromOpenAlex(o: unknown): Work | null {
	if (!isObj(o)) return null;
	const w: Work = { title: str(o.title) || str(o.display_name) };
	const id = str(o.id).replace(/^https?:\/\/openalex\.org\//, "");
	if (id) w.oa = id;
	const doi = normDoi(str(o.doi));
	if (doi) w.doi = doi;
	const ax = arxivOf(doi);
	if (ax) w.arxiv = ax;
	if (typeof o.publication_year === "number") w.year = o.publication_year;
	const a = authorsLabel(o.authorships, (x) => (isObj(x.author) ? str(x.author.display_name) : ""));
	if (a) w.authors = a;
	return w.title || w.oa ? w : null;
}

const works = (list: unknown, conv: (x: unknown) => Work | null) => (Array.isArray(list) ? list.map(conv).filter((w): w is Work => !!w) : []);

/** Semantic Scholar ids to try for a paper, best first. */
export function s2Ids(t: FetchTarget): { how: string; id: string }[] {
	const out: { how: string; id: string }[] = [];
	const doi = normDoi(t.doi);
	const ax = t.arxiv || arxivOf(doi);
	if (doi && !doi.startsWith("10.48550/arxiv.")) out.push({ how: "doi", id: `DOI:${doi}` });
	if (ax) out.push({ how: "arxiv", id: `ARXIV:${ax}` });
	if (doi.startsWith("10.48550/arxiv.")) out.push({ how: "doi", id: `DOI:${doi}` });
	return out;
}

class Client {
	requests = 0;
	private last: Record<string, number> = {};
	constructor(private http: Http, private o: FetchOptions) {}

	private sleep(ms: number) {
		return ms > 0 && this.o.sleep ? this.o.sleep(ms) : Promise.resolve();
	}

	/** Request with spacing per host and retries on 429/5xx. Returns null on 404 or giving up. */
	async call(req: HttpRequest, host: "s2" | "oa"): Promise<unknown> {
		const gap = host === "s2" ? (this.o.s2Key ? 1100 : 3100) : 150;
		for (let attempt = 0; attempt < 6; attempt++) {
			if (this.o.cancelled?.()) throw new Cancelled();
			const wait = (this.last[host] ?? 0) + gap - Date.now();
			await this.sleep(wait);
			this.last[host] = Date.now();
			this.requests++;
			let r: HttpResponse;
			try {
				r = await this.http(req);
			} catch {
				await this.sleep(2000 * 2 ** attempt);
				continue;
			}
			if (r.status === 200) return r.json;
			if (r.status === 404 || r.status === 400) return null;
			if (r.status === 429 || r.status >= 500) {
				this.o.onProgress?.(`${host === "s2" ? "Semantic Scholar" : "OpenAlex"} is busy, waiting …`);
				await this.sleep(Math.min(60000, 2000 * 2 ** attempt));
				continue;
			}
			throw new Error(`${host === "s2" ? "Semantic Scholar" : "OpenAlex"}: HTTP ${r.status}`);
		}
		return null;
	}

	s2Headers(): Record<string, string> {
		return { "Content-Type": "application/json", ...(this.o.s2Key ? { "x-api-key": this.o.s2Key } : {}) };
	}

	oaSuffix(): string {
		return this.o.openAlexKey ? `&api_key=${encodeURIComponent(this.o.openAlexKey)}` : "";
	}
}

export class Cancelled extends Error {
	constructor() {
		super("cancelled");
	}
}

/** Fetch reference lists (and citing works) for the given papers. */
export async function fetchCitations(targets: FetchTarget[], http: Http, o: FetchOptions): Promise<FetchResult> {
	const c = new Client(http, o);
	const fields = ["paperId", "externalIds", "title", nested("references"), ...(o.citedBy ? [nested("citations")] : [])].join(",");
	const found = new Map<string, { p: Obj; via: string }>();

	// 1. Semantic Scholar batch, one round per id kind
	for (let round = 0; round < 3; round++) {
		const todo = targets
			.filter((t) => !found.has(t.key))
			.map((t) => ({ t, id: s2Ids(t)[round] }))
			.filter((x): x is { t: FetchTarget; id: { how: string; id: string } } => !!x.id);
		for (let i = 0; i < todo.length; i += 50) {
			const batch = todo.slice(i, i + 50);
			o.onProgress?.(`Semantic Scholar: ${found.size} of ${targets.length} papers found …`);
			const res = await c.call(
				{ url: `${S2}/paper/batch?fields=${fields}`, method: "POST", body: JSON.stringify({ ids: batch.map((b) => b.id.id) }), headers: c.s2Headers() },
				"s2"
			);
			if (!Array.isArray(res)) continue;
			res.forEach((p, j) => {
				if (isObj(p) && str(p.paperId)) found.set(batch[j].t.key, { p, via: `s2:${batch[j].id.how}` });
			});
		}
	}

	// 2. Title match for the rest
	for (const t of targets) {
		if (found.has(t.key) || normTitle(t.title).length < 16) continue;
		o.onProgress?.(`Semantic Scholar: title search for ${t.key} …`);
		const res = await c.call({ url: `${S2}/paper/search/match?query=${encodeURIComponent(t.title.slice(0, 300))}&fields=${fields}`, headers: c.s2Headers() }, "s2");
		const hit = isObj(res) && Array.isArray(res.data) ? res.data[0] : null;
		if (isObj(hit) && normTitle(str(hit.title)) === normTitle(t.title)) found.set(t.key, { p: hit, via: "s2:title" });
	}

	const papers: Record<string, PaperCitations> = {};
	for (const t of targets) {
		const f = found.get(t.key);
		if (!f) continue;
		papers[t.key] = {
			fetched: o.today,
			via: f.via,
			s2: str(f.p.paperId),
			refs: works(f.p.references, workFromS2),
			citedBy: o.citedBy ? works(f.p.citations, workFromS2) : [],
		};
	}

	// 3. OpenAlex for papers without a reference list
	for (const t of targets) {
		const have = papers[t.key];
		if (have && have.refs.length) continue;
		const doi = normDoi(t.doi);
		const dois = [doi, t.arxiv ? `10.48550/arxiv.${t.arxiv}` : ""].filter((d, i, a) => d && a.indexOf(d) === i);
		let w: Obj | null = null;
		let via = "";
		o.onProgress?.(`OpenAlex: ${t.key} …`);
		for (const d of dois) {
			const r = await c.call({ url: `${OPENALEX}/works/doi:${d}?select=id,doi,title,referenced_works${c.oaSuffix()}` }, "oa");
			if (isObj(r) && str(r.id)) {
				w = r;
				via = "openalex:doi";
				break;
			}
		}
		if (!w && normTitle(t.title).length > 15) {
			const q = encodeURIComponent(t.title.slice(0, 250).replace(/[,|:]/g, " "));
			const r = await c.call({ url: `${OPENALEX}/works?filter=title.search:${q}&per-page=5&select=id,doi,title,referenced_works${c.oaSuffix()}` }, "oa");
			const hit = isObj(r) && Array.isArray(r.results) ? r.results.find((x) => isObj(x) && normTitle(str(x.title)) === normTitle(t.title)) : null;
			if (isObj(hit)) {
				w = hit;
				via = "openalex:title";
			}
		}
		if (!w) continue;
		const ids = (Array.isArray(w.referenced_works) ? w.referenced_works : []).map((x) => str(x).replace(/^https?:\/\/openalex\.org\//, "")).filter(Boolean);
		const refs: Work[] = [];
		for (let i = 0; i < ids.length; i += 50) {
			const r = await c.call(
				{ url: `${OPENALEX}/works?filter=openalex:${ids.slice(i, i + 50).join("|")}&per-page=50&select=id,doi,title,publication_year,authorships${c.oaSuffix()}` },
				"oa"
			);
			if (isObj(r)) refs.push(...works(r.results, workFromOpenAlex));
		}
		const oa = str(w.id).replace(/^https?:\/\/openalex\.org\//, "");
		if (have) {
			have.refs = refs;
			have.oa = oa;
			have.via += `+${via}`;
		} else {
			papers[t.key] = { fetched: o.today, via, oa, refs, citedBy: [] };
		}
	}
	return { papers, unresolved: targets.filter((t) => !papers[t.key]).map((t) => t.key), requests: c.requests };
}

/** Metadata of one paper for a new Zotero item. */
export interface PaperMeta {
	title: string;
	authors: string[];
	year: number | null;
	date: string;
	venue: string;
	journal: string;
	doi: string;
	arxiv: string;
	url: string;
	abstract: string;
	types: string[];
}

/** Semantic Scholar id for user input: DOI, arXiv id or URL, S2 URL or id. */
export function s2IdOfInput(input: string): string | null {
	const v = input.trim();
	if (!v) return null;
	const s2 = /semanticscholar\.org\/paper\/(?:[^/]+\/)?([0-9a-f]{40})/i.exec(v) ?? /^([0-9a-f]{40})$/i.exec(v);
	if (s2) return s2[1];
	const doi = normDoi(v);
	const ax = arxivOf(doi) || (/^\d{4}\.\d{4,5}(v\d+)?$/.test(v) ? v.replace(/v\d+$/, "") : arxivOf(v));
	if (ax) return `ARXIV:${ax}`;
	if (/^10\.\d{4,9}\/\S+$/.test(doi)) return `DOI:${doi}`;
	return null;
}

export async function fetchPaperMeta(id: string, http: Http, o: Pick<FetchOptions, "s2Key" | "sleep" | "onProgress">): Promise<PaperMeta | null> {
	const c = new Client(http, { ...o, today: "" });
	const fields = "title,authors,year,venue,externalIds,publicationDate,abstract,publicationTypes,journal,url";
	const r = await c.call({ url: `${S2}/paper/${encodeURIComponent(id).replace(/%3A/g, ":")}?fields=${fields}`, headers: c.s2Headers() }, "s2");
	if (!isObj(r) || !str(r.title)) return null;
	const ext = isObj(r.externalIds) ? r.externalIds : {};
	const doi = normDoi(str(ext.DOI));
	return {
		title: str(r.title),
		authors: Array.isArray(r.authors) ? r.authors.map((a) => (isObj(a) ? str(a.name) : "")).filter(Boolean) : [],
		year: typeof r.year === "number" ? r.year : null,
		date: str(r.publicationDate) || (typeof r.year === "number" ? String(r.year) : ""),
		venue: str(r.venue),
		journal: isObj(r.journal) ? str(r.journal.name) : "",
		doi,
		arxiv: str(ext.ArXiv) || arxivOf(doi),
		url: str(r.url),
		abstract: str(r.abstract),
		types: Array.isArray(r.publicationTypes) ? r.publicationTypes.map(str) : [],
	};
}
