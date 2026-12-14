import { describe, expect, it } from "vitest";
import {
	CitationStore,
	LibraryIndex,
	arxivOf,
	deriveCitations,
	emptyStore,
	parseCitationFile,
	serializeStore,
	snowballCandidates,
	workId,
} from "../src/citations/model";
import { Http, HttpRequest, fetchCitations, fetchPaperMeta, s2IdOfInput } from "../src/citations/fetch";
import { itemTypeOf, zoteroItem, collectionPaths } from "../src/zotero/item";

describe("citations.json, old format", () => {
	it("keeps only edges between loaded keys, deduplicated, counts in-corpus citations", () => {
		const text = JSON.stringify({
			generated: "2026-12-11",
			edges: [
				{ from: "A", to: "B", via: "s2" },
				{ from: "A", to: "B", via: "title" },
				{ from: "C", to: "B", via: "openalex" },
				{ from: "A", to: "X", via: "s2" },
				{ from: "A", to: "A", via: "s2" },
			],
		});
		const file = parseCitationFile(text);
		expect(file.errors).toEqual([]);
		const c = deriveCitations(file, new LibraryIndex([]), new Set(["A", "B", "C"]), new Set(["A", "B", "C"]));
		expect(c.edges).toHaveLength(2);
		expect(c.inCorpusCitations).toEqual({ B: 2 });
	});
	it("reports invalid files", () => {
		expect(parseCitationFile("{").errors).toHaveLength(1);
		expect(parseCitationFile("{}").errors).toHaveLength(1);
	});
});

describe("resolveCitationsPath", () => {
	it("defaults to the project folder", async () => {
		const { resolveCitationsPath, DEFAULT_SETTINGS } = await import("../src/settings");
		expect(resolveCitationsPath({ ...DEFAULT_SETTINGS, projectPath: "Projekte/P/P.md", extractionPath: "" })).toBe("Projekte/P/citations.json");
		expect(resolveCitationsPath({ ...DEFAULT_SETTINGS, projectPath: "Projekte/P/P.md", citationsPath: "x.json" })).toBe("x.json");
	});
});

describe("identifiers", () => {
	it("finds arXiv ids in DOIs, URLs and venues", () => {
		expect(arxivOf("10.48550/arXiv.2411.04983")).toBe("2411.04983");
		expect(arxivOf("", "https://arxiv.org/abs/2411.04983v2")).toBe("2411.04983");
		expect(arxivOf("10.1109/icra.2025.1")).toBe("");
	});
	it("parses user input", () => {
		expect(s2IdOfInput("https://doi.org/10.1109/ICRA.2025.123")).toBe("DOI:10.1109/icra.2025.123");
		expect(s2IdOfInput("2411.04983")).toBe("ARXIV:2411.04983");
		expect(s2IdOfInput("https://arxiv.org/abs/2411.04983v1")).toBe("ARXIV:2411.04983");
		expect(s2IdOfInput("10.48550/arXiv.2411.04983")).toBe("ARXIV:2411.04983");
		expect(s2IdOfInput("https://www.semanticscholar.org/paper/DINO-WM/" + "a".repeat(40))).toBe("a".repeat(40));
		expect(s2IdOfInput("hello")).toBeNull();
	});
});

// ---- fixture answers of Semantic Scholar and OpenAlex

const s2paper = (id: string, title: string, ext: Record<string, string>, refs: unknown[], cites: unknown[] = []) => ({
	paperId: id,
	externalIds: ext,
	title,
	references: refs,
	citations: cites,
});
const ref = (id: string, title: string, ext: Record<string, string> = {}, year = 2024) => ({
	paperId: id,
	externalIds: ext,
	title,
	year,
	authors: [{ name: "Ada Lovelace" }, { name: "Alan Turing" }],
	venue: "",
});

const PAPERS = {
	"DOI:10.1/a": s2paper("sA", "Paper A about latent world models", { DOI: "10.1/a" }, [
		ref("sB", "Paper B about quantized planners", { ArXiv: "2401.00002" }),
		ref("sX", "Outside work X on compression of transformers"),
		ref("sY", "Outside work Y on visual robustness of agents"),
	], [ref("sZ", "Newer work Z citing A and B", {}, 2026)]),
	"ARXIV:2401.00002": s2paper("sB", "Paper B about quantized planners", { ArXiv: "2401.00002" }, [ref("sX", "Outside work X on compression of transformers")], [
		ref("sZ", "Newer work Z citing A and B", {}, 2026),
	]),
};

function fakeHttp(log: HttpRequest[]): Http {
	let busy = 1;
	return async (req) => {
		log.push(req);
		if (req.url.includes("/paper/batch")) {
			if (busy-- > 0) return { status: 429, json: null };
			const ids = (JSON.parse(req.body ?? "{}") as { ids: string[] }).ids;
			return { status: 200, json: ids.map((i) => (PAPERS as Record<string, unknown>)[i] ?? null) };
		}
		if (req.url.includes("/paper/search/match")) {
			return { status: 200, json: { data: [s2paper("sC", "Paper C only findable by its title", {}, [])] } };
		}
		if (req.url.includes("openalex.org/works/doi:")) {
			return { status: 200, json: { id: "https://openalex.org/W1", title: "Paper C only findable by its title", referenced_works: ["https://openalex.org/W9"] } };
		}
		if (req.url.includes("openalex.org/works?filter=openalex:W9")) {
			return {
				status: 200,
				json: { results: [{ id: "https://openalex.org/W9", doi: "https://doi.org/10.9/x", title: "Outside work X on compression of transformers", publication_year: 2023, authorships: [] }] },
			};
		}
		return { status: 404, json: null };
	};
}

const targets = [
	{ key: "A", doi: "10.1/a", arxiv: "", title: "Paper A about latent world models" },
	{ key: "B", doi: "", arxiv: "2401.00002", title: "Paper B about quantized planners" },
	{ key: "C", doi: "10.3/c", arxiv: "", title: "Paper C only findable by its title" },
	{ key: "D", doi: "", arxiv: "", title: "short" },
];

describe("fetching (fixture answers)", () => {
	it("resolves by DOI, arXiv and title, retries on 429, falls back to OpenAlex", async () => {
		const log: HttpRequest[] = [];
		const res = await fetchCitations(targets, fakeHttp(log), { today: "2026-12-14", citedBy: true });
		expect(Object.keys(res.papers).sort()).toEqual(["A", "B", "C"]);
		expect(res.unresolved).toEqual(["D"]);
		expect(res.papers.A.via).toBe("s2:doi");
		expect(res.papers.B.via).toBe("s2:arxiv");
		expect(res.papers.C.via).toBe("s2:title+openalex:doi");
		expect(res.papers.A.refs.map((w) => w.s2)).toEqual(["sB", "sX", "sY"]);
		expect(res.papers.A.refs[0]).toMatchObject({ arxiv: "2401.00002", authors: "Lovelace et al.", year: 2024 });
		expect(res.papers.A.citedBy.map((w) => w.s2)).toEqual(["sZ"]);
		expect(res.papers.C.refs).toEqual([{ oa: "W9", doi: "10.9/x", title: "Outside work X on compression of transformers", year: 2023 }]);
		expect(log.filter((r) => r.url.includes("/paper/batch")).length).toBe(2); // one 429, one retry
		expect(log.every((r) => !r.headers?.["x-api-key"])).toBe(true);
	});

	it("derives edges, reference lists and snowballing candidates", async () => {
		const res = await fetchCitations(targets, fakeHttp([]), { today: "2026-12-14", citedBy: true });
		const store: CitationStore = { ...emptyStore(), papers: res.papers, ignored: ["s2:sY"] };
		const file = parseCitationFile(serializeStore(store));
		expect(file.store?.papers.A.refs).toHaveLength(3);
		const lib = new LibraryIndex([
			{ key: "A", doi: "10.1/a", arxiv: "", title: "Paper A about latent world models" },
			{ key: "B", doi: "", arxiv: "2401.00002", title: "Paper B about quantized planners" },
			{ key: "C", doi: "10.3/c", arxiv: "", title: "Paper C only findable by its title" },
		]);
		const c = deriveCitations(file, lib, new Set(["A", "B", "C"]), new Set(["A", "B", "C"]));
		expect(c.edges).toEqual([{ from: "A", to: "B", via: "s2" }]);
		expect(c.refs.get("A")?.map((m) => m.key)).toEqual(["B", null, null]);

		const back = snowballCandidates(c, new Set(["A", "B", "C"]), "backward", new Set(file.store?.ignored));
		// X is cited by A, B (S2) and C (OpenAlex, matched by title) → one candidate with 3 links
		expect(back[0].work.title).toBe("Outside work X on compression of transformers");
		expect(back[0].keys.sort()).toEqual(["A", "B", "C"]);
		expect(back.find((x) => x.work.s2 === "sY")?.ignored).toBe(true);
		const fwd = snowballCandidates(c, new Set(["A", "B"]), "forward", new Set());
		expect(fwd.map((x) => [x.work.s2, x.keys.length])).toEqual([["sZ", 2]]);
		// works added in this session are hidden
		expect(snowballCandidates(c, new Set(["A", "B", "C"]), "backward", new Set(), new Set([workId(back[0].work)]))[0].work.s2).toBe("sY");
	});

	it("reads metadata for a new item", async () => {
		const http: Http = async () => ({
			status: 200,
			json: {
				title: "DINO-WM: World Models on Pre-trained Visual Features",
				authors: [{ name: "Gaoyue Zhou" }, { name: "Lerrel Pinto" }],
				year: 2024,
				publicationDate: "2024-11-07",
				venue: "International Conference on Machine Learning",
				journal: { name: "ArXiv" },
				externalIds: { ArXiv: "2411.04983", DOI: "10.48550/arXiv.2411.04983" },
				abstract: "…",
				publicationTypes: ["JournalArticle", "Conference"],
			},
		});
		const m = await fetchPaperMeta("ARXIV:2411.04983", http, {});
		expect(m?.arxiv).toBe("2411.04983");
		expect(itemTypeOf(m!)).toBe("conferencePaper");
		const item = zoteroItem(m!, "COLL1");
		expect(item).toMatchObject({
			itemType: "conferencePaper",
			proceedingsTitle: "International Conference on Machine Learning",
			DOI: "10.48550/arxiv.2411.04983",
			url: "https://arxiv.org/abs/2411.04983",
			collections: ["COLL1"],
			date: "2024-11-07",
		});
		expect(item.creators).toEqual([
			{ creatorType: "author", firstName: "Gaoyue", lastName: "Zhou" },
			{ creatorType: "author", firstName: "Lerrel", lastName: "Pinto" },
		]);
		expect(itemTypeOf({ ...m!, types: [], venue: "" })).toBe("preprint");
		expect(zoteroItem({ ...m!, types: [], venue: "" }, "")).toMatchObject({ repository: "arXiv", archiveID: "arXiv:2411.04983" });
	});

	it("builds collection paths", () => {
		const p = collectionPaths([
			{ key: "a", name: "04_LWM", parent: null },
			{ key: "b", name: "07_Snowballing", parent: "a" },
		]);
		expect(p.get("b")).toBe("04_LWM/07_Snowballing");
	});
});
