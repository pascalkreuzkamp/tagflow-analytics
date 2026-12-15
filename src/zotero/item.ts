/** Zotero item data for a paper added from its DOI or arXiv id. Pure module. */
import type { PaperMeta } from "../citations/fetch";

export function creatorOf(name: string): { creatorType: "author"; firstName: string; lastName: string } {
	const parts = name.trim().split(/\s+/);
	const lastName = parts.pop() ?? "";
	return { creatorType: "author", firstName: parts.join(" "), lastName };
}

/** Item type: conference paper, journal article or preprint. */
export function itemTypeOf(m: PaperMeta): "conferencePaper" | "journalArticle" | "preprint" {
	const realDoi = m.doi && !m.doi.startsWith("10.48550/arxiv.");
	if (m.types.includes("Conference") && m.venue) return "conferencePaper";
	if (realDoi && (m.journal || m.types.includes("JournalArticle")) && !/arxiv/i.test(m.journal || m.venue)) return "journalArticle";
	return "preprint";
}

export function zoteroItem(m: PaperMeta, collectionKey: string): Record<string, unknown> {
	const type = itemTypeOf(m);
	const item: Record<string, unknown> = {
		itemType: type,
		title: m.title,
		creators: m.authors.map(creatorOf),
		date: m.date,
		abstractNote: m.abstract,
		collections: collectionKey ? [collectionKey] : [],
		tags: [],
		relations: {},
	};
	const doi = m.doi || (m.arxiv ? `10.48550/arXiv.${m.arxiv}` : "");
	if (doi) item.DOI = doi;
	item.url = m.arxiv ? `https://arxiv.org/abs/${m.arxiv}` : m.doi ? `https://doi.org/${m.doi}` : m.url;
	if (type === "conferencePaper") item.proceedingsTitle = m.venue;
	if (type === "journalArticle") item.publicationTitle = m.journal || m.venue;
	if (type === "preprint" && m.arxiv) {
		item.repository = "arXiv";
		item.archiveID = `arXiv:${m.arxiv}`;
	}
	return item;
}

/** Collection path ("a/b/c") of every collection, by key. */
export function collectionPaths(list: { key: string; name: string; parent: string | null }[]): Map<string, string> {
	const byKey = new Map(list.map((c) => [c.key, c]));
	const out = new Map<string, string>();
	const path = (k: string, depth = 0): string => {
		const c = byKey.get(k);
		if (!c || depth > 50) return "";
		return c.parent ? `${path(c.parent, depth + 1)}/${c.name}` : c.name;
	};
	for (const c of list) out.set(c.key, path(c.key));
	return out;
}
