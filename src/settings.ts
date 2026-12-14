export interface TagFlowSettings {
	/** Vault path of the project note (schema, gaps, presets). */
	projectPath: string;
	/** Vault path of the legacy extraction_all.json (read only; fallback until notes exist; "" = none). */
	extractionPath: string;
	/** Vault folder with the ZotFlow paper notes (read only). */
	notesFolder: string;
	/** Vault path of tagflow-config.json. Empty = next to the extraction JSON. */
	configPath: string;
	/** Vault path of citations.json. Empty = next to the extraction JSON. */
	citationsPath: string;
	/** Also load the papers excluded after extraction (shown as a grey group). */
	showExcluded: boolean;
	/** Matrix: cells with 1..thinThreshold papers are marked as "thin". */
	thinThreshold: number;
	/** Graph: strongest k edges per paper. */
	graphK: number;
	/** Graph: minimum similarity for an edge (0..1). */
	graphMinSimilarity: number;
	/** Graph: share of foreign topics among the k neighbours that marks a bridge. */
	bridgeThreshold: number;
	/** Graph: zoom level from which labels are drawn. */
	labelZoom: number;
	/** Neighbours tab: number of nearest papers. */
	neighborsK: number;
	/** Optional facet for cleaned Zotero tags from allowed namespaces. */
	tagFacet: boolean;
	tagNamespaces: string[];
	/** Extra-field name used by Reading List+ (also read as frontmatter key in snake case). */
	readStatusField: string;
	/** Statuses that count as read / in progress / not to be read. All others count as open. */
	readDone: string[];
	readActive: string[];
	readSkip: string[];
	/** Opt-in for network access (Zotero Web API, citation sources). Off by default. */
	allowNetwork: boolean;
	/** Zotero API key with write access, entered by the user. */
	zoteroApiKey: string;
	/** Optional Semantic Scholar and OpenAlex API keys (higher rate limits). */
	s2ApiKey: string;
	openAlexKey: string;
	/** Favourite papers (Zotero keys) per project name. */
	favorites: Record<string, string[]>;
}

const REVIEW_DIR =
	"Promotion/Projects/World Model Compression/Research/Systematic Literature Review";

export const DEFAULT_SETTINGS: TagFlowSettings = {
	projectPath: "Projekte/LWM - Mapping Review/LWM - Mapping Review.md",
	extractionPath: `${REVIEW_DIR}/extraction_all.json`,
	notesFolder: "Source/Mapping Review - LWM",
	configPath: "",
	citationsPath: "",
	showExcluded: false,
	thinThreshold: 2,
	graphK: 5,
	graphMinSimilarity: 0.3,
	bridgeThreshold: 0.6,
	labelZoom: 2.5,
	neighborsK: 15,
	tagFacet: false,
	tagNamespaces: ["label", "axis", "topic", "doubt"],
	readStatusField: "Read_Status",
	readDone: ["Read"],
	readActive: ["Reading", "Skimmed", "To Summarize"],
	readSkip: ["Not Reading"],
	allowNetwork: false,
	zoteroApiKey: "",
	s2ApiKey: "",
	openAlexKey: "",
	favorites: {},
};

/** Keep only known keys (old 1.x data.json contains obsolete fields) and validate ranges. */
export function sanitizeSettings(raw: unknown): TagFlowSettings {
	const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
	const out: TagFlowSettings = { ...DEFAULT_SETTINGS, tagNamespaces: [...DEFAULT_SETTINGS.tagNamespaces] };
	const str = (k: keyof TagFlowSettings) => {
		if (typeof src[k] === "string") (out as unknown as Record<string, unknown>)[k] = (src[k] as string).trim();
	};
	const num = (k: keyof TagFlowSettings, min: number, max: number) => {
		const v = Number(src[k]);
		if (src[k] !== undefined && Number.isFinite(v)) {
			(out as unknown as Record<string, unknown>)[k] = Math.min(max, Math.max(min, v));
		}
	};
	str("projectPath");
	str("extractionPath");
	str("notesFolder");
	str("configPath");
	str("citationsPath");
	str("readStatusField");
	if (!out.readStatusField) out.readStatusField = DEFAULT_SETTINGS.readStatusField;
	for (const k of ["readDone", "readActive", "readSkip"] as const) {
		const v = src[k];
		out[k] = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : [...DEFAULT_SETTINGS[k]];
	}
	if (typeof src.showExcluded === "boolean") out.showExcluded = src.showExcluded;
	if (typeof src.tagFacet === "boolean") out.tagFacet = src.tagFacet;
	if (typeof src.allowNetwork === "boolean") out.allowNetwork = src.allowNetwork;
	str("zoteroApiKey");
	str("s2ApiKey");
	str("openAlexKey");
	if (src.favorites && typeof src.favorites === "object" && !Array.isArray(src.favorites)) {
		out.favorites = {};
		for (const [k, v] of Object.entries(src.favorites as Record<string, unknown>)) {
			if (Array.isArray(v)) out.favorites[k] = v.filter((x): x is string => typeof x === "string");
		}
	}
	num("thinThreshold", 0, 50);
	num("graphK", 1, 30);
	num("graphMinSimilarity", 0, 1);
	num("bridgeThreshold", 0, 1);
	num("labelZoom", 0.5, 10);
	num("neighborsK", 1, 100);
	if (Array.isArray(src.tagNamespaces)) {
		out.tagNamespaces = src.tagNamespaces.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim());
	}
	return out;
}

function dirOf(path: string): string {
	const i = path.lastIndexOf("/");
	return i < 0 ? "" : path.slice(0, i);
}

export function resolveConfigPath(s: TagFlowSettings): string {
	if (s.configPath) return s.configPath;
	const d = dirOf(s.extractionPath);
	return d ? `${d}/tagflow-config.json` : "tagflow-config.json";
}

export function resolveCitationsPath(s: TagFlowSettings): string {
	if (s.citationsPath) return s.citationsPath;
	const d = dirOf(s.projectPath) || dirOf(s.extractionPath);
	return d ? `${d}/citations.json` : "citations.json";
}
