import type { AiScreening } from "./data/aiScreening";
/** Metadata of a ZotFlow paper note, read from the frontmatter (never written). */
export interface NoteMeta {
	path: string;
	zoteroKey: string;
	citationKey: string;
	title: string;
	creators: string[];
	date: string;
	year: number | null;
	doi: string;
	url: string;
	publication: string;
	/** Zotero item type (journalArticle, conferencePaper, preprint …), "" if the template does not write it. */
	itemType?: string;
	/** Raw frontmatter tags, e.g. "#topic/E1". */
	tags: string[];
	/** Reading status (Reading List+), from frontmatter `read_status` or the Zotero Extra field. */
	readStatus: string | null;
	readStatusDate: string | null;
	/** Zotero library id from ZotFlow ("library-id"), 0 if unknown. */
	libraryId: number;
	/** ZotFlow item paths ("<Library>/<collection>/…/"); null if the template does not write them. */
	collections: string[] | null;
}

/** One paper of the corpus, normalised from its extraction block and joined with its note. */
export interface Paper {
	key: string;
	included: boolean;
	/** Label of the context collection (reviews, foundations …) for papers outside the corpus, else null. */
	context: string | null;
	exclusionCriterion: string | null;
	/** False when the JSON has no extraction block for this key. */
	extracted: boolean;
	title: string;
	shortName: string;
	/** Full cluster string, e.g. "E1 Compression and hardware". */
	topic: string;
	/** Topic code, e.g. "E1". Empty if no cluster. */
	topicCode: string;
	/** Position of the topic in the sorted topic list (colour slot), -1 = none. */
	topicIndex: number;
	/** Axis family of the topic: "E", "R", "V" or "". */
	axisFamily: string;
	venue: string;
	reviewStatus: string;
	source: string;
	/** Full values per field id, "other: …" kept verbatim. */
	raw: Record<string, string[]>;
	/** Values used by facets, matrix and similarity ("other: …" collapsed, D9 as codes). */
	values: Record<string, string[]>;
	/** raw ∪ values per field id, for the query language. */
	match: Record<string, Set<string>>;
	/** Object fields (e.g. D6 strength): key → reported text. */
	objects: Record<string, Record<string, string>>;
	/** Text and number fields. */
	text: Record<string, string>;
	keyFinding: string;
	evidence: Record<string, string>;
	/** Field with role "comment" (e.g. schema gaps). */
	comment: string;
	note: NoteMeta | null;
	year: number | null;
	/** "YYYY-MM" if the note date has a month. */
	month: string | null;
	/** Lower-case haystack for the full-text search (title, key finding, evidence quotes, key). */
	searchText: string;
	/** Reading status from the note (null = none). */
	readStatus: string | null;
	readStatusDate: string | null;
	/** AI style screening, null if not screened. */
	ai: AiScreening | null;
}

export interface Corpus {
	papers: Paper[];
	byKey: Map<string, Paper>;
	/** Schema order of values per field id (from metadata.schema.allowed_values plus derived fields). */
	order: Record<string, string[]>;
	version: string;
	/** Keys of loaded papers without a note. */
	withoutNote: string[];
	warnings: string[];
}

/* ---------- query language ---------- */

export interface FieldCondition {
	field: string;
	in?: string[];
	eq?: string;
	not_in?: string[];
	exists?: boolean;
}

export interface GroupCondition {
	group: string;
}

export interface AllCondition {
	all: Query[];
}

export interface AnyCondition {
	any: Query[];
}

export interface NoneCondition {
	none: Query[];
}

export type Query = FieldCondition | GroupCondition | AllCondition | AnyCondition | NoneCondition;

/** A group is a query with an optional display label. */
export type GroupDef = Query & { label?: string };

/* ---------- filter state ---------- */

/** 1 = must, -1 = must not. Neutral values are absent. */
export type FacetState = Record<string, 1 | -1>;

export interface FilterState {
	facets: Record<string, FacetState>;
	/** Facet combination within one facet: "any" (default, OR) or "all" (AND). */
	modes: Record<string, "any" | "all">;
	search: string;
}

/** A set of papers picked in another view (matrix cell, gap card), acting as an extra filter. */
export interface Scope {
	label: string;
	keys: string[];
}

/* ---------- config ---------- */

export interface GapDef {
	id: string;
	title: string;
	question?: string;
	query: Query | null;
	context_query?: Query | null;
	context_label?: string;
	thresholds?: { open: number; thin: number };
	note?: string;
	/** Papers of a manual card (query null), or extra papers to mention. */
	papers?: string[];
	matrix?: { preset: string; filter?: Record<string, FacetState> };
}

export interface MatrixAxis {
	field: string;
	/** Optional subset and order of values. */
	values?: string[];
}

export interface MatrixPreset {
	id: string;
	label: string;
	rows: MatrixAxis;
	cols: MatrixAxis;
	/** Optional global filter applied when the preset is opened. */
	filter?: Record<string, FacetState>;
}

export interface FilterPreset {
	label: string;
	filter: FilterState;
	/** Optional fixed paper set, applied as scope. */
	scope?: Scope;
	/** Saved view: the tab to open … */
	tab?: string;
	/** … and its settings (graph mode, bubbles, matrix axes …). */
	view?: Record<string, unknown>;
}

/** Profile of the planned paper: values per field id or alias. */
export interface PlannedPaper {
	label: string;
	topic?: string;
	values: Record<string, string[]>;
}

export interface TagflowConfig {
	version: number;
	groups: Record<string, GroupDef>;
	gaps: GapDef[];
	planned_paper: PlannedPaper;
	presets: Record<string, FilterPreset>;
	matrix_presets: MatrixPreset[];
	similarity: { weights: Record<string, number> };
}
