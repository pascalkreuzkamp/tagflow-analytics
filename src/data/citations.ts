/** citations.json from scripts/build_citations.py (edges inside the corpus only). */
export interface CitationEdge {
	from: string;
	to: string;
	via: string;
}

export interface Citations {
	generated: string;
	edges: CitationEdge[];
	unresolved: string[];
	/** Number of citations each paper receives from inside the corpus. */
	inCorpusCitations: Record<string, number>;
}

export function parseCitations(text: string, knownKeys: Set<string>): { citations: Citations | null; errors: string[] } {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (e) {
		return { citations: null, errors: [`citations.json: ${e instanceof Error ? e.message : String(e)}`] };
	}
	if (!raw || typeof raw !== "object" || !Array.isArray((raw as { edges?: unknown }).edges)) {
		return { citations: null, errors: ["citations.json: no edges list"] };
	}
	const r = raw as { generated?: unknown; edges: unknown[]; unresolved?: unknown };
	const errors: string[] = [];
	const edges: CitationEdge[] = [];
	const seen = new Set<string>();
	for (const e of r.edges) {
		if (!e || typeof e !== "object") continue;
		const { from, to, via } = e as Record<string, unknown>;
		if (typeof from !== "string" || typeof to !== "string" || from === to) continue;
		if (!knownKeys.has(from) || !knownKeys.has(to)) continue;
		const id = `${from}>${to}`;
		if (seen.has(id)) continue;
		seen.add(id);
		edges.push({ from, to, via: typeof via === "string" ? via : "" });
	}
	const inCorpusCitations: Record<string, number> = {};
	for (const e of edges) inCorpusCitations[e.to] = (inCorpusCitations[e.to] ?? 0) + 1;
	return {
		citations: {
			generated: typeof r.generated === "string" ? r.generated : "",
			edges,
			unresolved: Array.isArray(r.unresolved) ? r.unresolved.filter((x): x is string => typeof x === "string") : [],
			inCorpusCitations,
		},
		errors,
	};
}
