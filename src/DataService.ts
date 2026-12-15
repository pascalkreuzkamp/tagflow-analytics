import { Notice, TAbstractFile, TFile, debounce, normalizePath, parseYaml, requestUrl, stringifyYaml } from "obsidian";
import type TagFlowPlugin from "../main";
import {
	CitationStore,
	Citations,
	LibraryEntry,
	LibraryIndex,
	ParsedCitationFile,
	Work,
	deriveCitations,
	emptyStore,
	libraryEntry,
	parseCitationFile,
	serializeStore,
	workId,
} from "./citations/model";
import { Cancelled, FetchTarget, Http, fetchCitations, fetchPaperMeta, s2IdOfInput } from "./citations/fetch";
import { zoteroItem } from "./zotero/item";
import { defaultConfig, parseConfig, serializeConfig } from "./data/config";
import { ExtractionRecord, LegacyEntry, inferLegacySchema, legacyEntries, sameRecord } from "./data/extraction";
import { AiScreening, aiScreeningsFromJson, resolveScreeningKeys, sameAiScreening, titlesFromJson } from "./data/aiScreening";
import { ZoteroClient } from "./zotero/ZoteroClient";
import { extractionNoteHtml, yamlFromNoteHtml } from "./zotero/notes";
import { runZotflowSync } from "./zotero/sync";
import { parseExtractionBlock } from "./data/extraction";
import { applySchema } from "./data/fields";
import { buildProjectCorpus, noteMetaFromFrontmatter } from "./data/loader";
import { Project, Section, Yaml, parseProjectNote, renderProjectNote } from "./data/project";
import { pathsToCheck, reconcileCollections } from "./data/collectionKeys";
import { profileProblems } from "./analysis/neighbors";
import type { ProjectSchema } from "./data/schema";
import { ParsedNote, assembleEntries, collectionPathsOf, findExtraction, membership, missingCollectionHint, parseSourceNoteBody } from "./data/zotflow";
import { applyGroups } from "./data/query";
import { resolveCitationsPath, resolveConfigPath } from "./settings";
import type { Corpus, NoteMeta, TagflowConfig } from "./types";
import type { ReportData } from "./report/render";
import { EXPORT_FOLDER, buildStaticExport } from "./report/static";
import { valueLabel } from "./ui/common";

export interface DataState {
	corpus: Corpus;
	config: TagflowConfig;
	citations: Citations | null;
	/** citations.json as read (reference lists, ignored candidates). */
	citationFile: ParsedCitationFile | null;
	/** All papers of the notes folder, for matching references. */
	library: LibraryIndex;
	/** Project from the project note; null = legacy mode (schema inferred, config JSON). */
	project: Project | null;
	schema: ProjectSchema;
	/** Parsed ZotFlow notes by Zotero key (annotations, child notes, extraction block). */
	notes: Map<string, ParsedNote>;
	/** Papers of the legacy extraction JSON (transition only). */
	legacy: LegacyEntry[];
	/** Keys whose edit was written to Zotero but is not yet synced into the note. */
	pending: Set<string>;
	/** Messages about missing files, invalid config entries and the like. */
	problems: string[];
	configPath: string;
	citationsPath: string;
}

type Listener = (s: DataState) => void;

/**
 * Bridge between the vault and the pure data layer. Reads the extraction
 * JSON, the note frontmatter and citations.json; reads and writes only
 * tagflow-config.json and explicit export files.
 */
export class DataService {
	state: DataState | null = null;
	private listeners = new Set<Listener>();
	private loading: Promise<DataState | null> | null = null;
	private lastConfigText: string | null = null;
	private watching = false;
	private reloadSoon = debounce(() => void this.reload(), 800, true);
	private emptyListeners = new Set<(problems: string[]) => void>();
	private lastProjectText: string | null = null;
	/** Edits written to Zotero, shown until ZotFlow brought them into the note. */
	private pendingEdits = new Map<string, ExtractionRecord>();
	/** Papers that got a new extraction note in this session (guards against duplicates before the sync). */
	readonly created = new Set<string>();
	/** Library entries of every ZotFlow note (collected by readNotes). */
	private libraryEntries: LibraryEntry[] = [];
	/** Works added to Zotero in this session, hidden until ZotFlow brought their notes. */
	readonly addedWorks = new Set<string>();
	private lastCitationsText: string | null = null;
	/** Collection paths found in the notes of the last load. */
	private seenCollections = new Set<string>();
	/** Collection checks already asked of Zotero in this session (one per set of paths). */
	private checkedCollections = new Set<string>();
	readonly yaml: Yaml = { parse: (s) => parseYaml(s), stringify: (v) => stringifyYaml(v) };

	constructor(private plugin: TagFlowPlugin) {}

	private get app() {
		return this.plugin.app;
	}

	private get settings() {
		return this.plugin.settings;
	}

	subscribe(fn: Listener): () => void {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	/** Load once (lazily, on first use). */
	async ensureLoaded(): Promise<DataState | null> {
		if (this.state) return this.state;
		return this.reload();
	}

	async reload(): Promise<DataState | null> {
		if (this.loading) return this.loading;
		this.loading = this.doLoad().finally(() => (this.loading = null));
		return this.loading;
	}

	private async doLoad(): Promise<DataState | null> {
		this.startWatching();
		const adapter = this.app.vault.adapter;
		const problems: string[] = [];
		const extractionPath = normalizePath(this.settings.extractionPath);
		// Legacy extraction JSON: optional fallback until every paper has an extraction note.
		let json: unknown = null;
		if (this.settings.extractionPath && (await adapter.exists(extractionPath))) {
			try {
				json = JSON.parse(await adapter.read(extractionPath));
			} catch (e) {
				problems.push(`Extraction file is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
			}
		}

		const projectPath = normalizePath(this.settings.projectPath);
		let project: Project | null = null;
		let schema: ProjectSchema;
		let config: TagflowConfig | null = null;
		let configPath = normalizePath(resolveConfigPath(this.settings));
		if (this.settings.projectPath && (await adapter.exists(projectPath))) {
			const text = await adapter.read(projectPath);
			this.lastProjectText = text;
			const base = projectPath.split("/").pop()?.replace(/\.md$/, "") ?? "";
			const parsed = parseProjectNote(text, this.yaml, base);
			project = parsed.project;
			schema = project.schema;
			config = project.config;
			configPath = projectPath;
			problems.push(...parsed.errors.map((e) => `Project: ${e}`));
		} else if (json) {
			schema = inferLegacySchema(json);
			applySchema(schema);
		} else {
			problems.push(`Neither project note (${projectPath}) nor extraction file found.`);
			this.state = null;
			this.notify(null, problems);
			return null;
		}

		const legacyKeys = new Set(json ? legacyEntries(json, "").map((e) => e.key) : []);
		const parsedNotes = await this.readNotes(project?.name ?? "", (m) =>
			legacyKeys.has(m.zoteroKey) ||
				!project?.collection ||
				!m.collections ||
				[project.collection, ...(project.context ?? []).map((c) => c.collection)].some((c) => membership(m.collections ?? [], c) !== null)
		);
		for (const n of parsedNotes) {
			const want = this.pendingEdits.get(n.meta.zoteroKey);
			if (!want) continue;
			if (n.extraction?.record && sameRecord(n.extraction.record, want)) this.pendingEdits.delete(n.meta.zoteroKey);
			else n.extraction = { noteKey: n.extraction?.noteKey ?? "", line: n.extraction?.line ?? 0, errors: [], record: want };
		}
		const legacy = json ? legacyEntries(json, project?.name ?? "", project?.schema.version ?? 1) : [];
		const assembled = assembleEntries(parsedNotes, legacy, {
			collection: project?.collection ?? "",
			subcollectionTopic: (project?.subcollectionsAs ?? "topic") === "topic",
			context: this.settings.showExcluded ? project?.context ?? [] : [],
		});
		problems.push(...assembled.problems);
		if (project) {
			const hints = [
				missingCollectionHint(project.collection, this.seenCollections),
				...(project.context ?? []).map((c) => missingCollectionHint(c.collection, this.seenCollections, `context collection (${c.label})`)),
			];
			problems.push(...hints.filter((h): h is string => h !== null));
			void this.checkCollectionKeys(project, projectPath);
		}
		const entries = assembled.entries;
		const corpus = buildProjectCorpus(entries, schema, {
			includeExcluded: this.settings.showExcluded,
			tagNamespaces: this.settings.tagFacet ? this.settings.tagNamespaces : [],
		}, String((json as { metadata?: { version?: unknown } })?.metadata?.version ?? ""));
		problems.push(...corpus.warnings);
		this.applyFavorites(corpus, project?.name ?? "");

		if (config) {
			// from the project note
		} else if (await adapter.exists(configPath)) {
			const text = await adapter.read(configPath);
			this.lastConfigText = text;
			const parsed = parseConfig(text);
			config = parsed.config;
			problems.push(...parsed.errors.map((e) => `Config: ${e}`));
		} else {
			config = defaultConfig();
		}
		problems.push(...applyGroups(corpus, config.groups).map((e) => `Config: ${e}`));
		problems.push(...profileProblems(config.planned_paper, corpus.papers).map((e) => `Planned paper: ${e}`));

		const citationsPath = normalizePath(resolveCitationsPath(this.settings));
		let citationFile: ParsedCitationFile | null = null;
		if (await adapter.exists(citationsPath)) {
			const text = await adapter.read(citationsPath);
			this.lastCitationsText = text;
			citationFile = parseCitationFile(text);
			problems.push(...citationFile.errors);
			if (!citationFile.store && !citationFile.legacyEdges) citationFile = null;
		}
		const library = new LibraryIndex(this.libraryEntries);
		const citations = citationFile ? this.derive(citationFile, library, corpus) : null;

		const notes = new Map(parsedNotes.map((n) => [n.meta.zoteroKey, n]));
		this.state = {
			corpus,
			config,
			citations,
			citationFile,
			library,
			problems,
			configPath,
			citationsPath,
			project,
			schema,
			notes,
			legacy,
			pending: new Set(this.pendingEdits.keys()),
		};
		console.info(
			`TagFlow Research: ${corpus.papers.length} papers loaded (${corpus.papers.filter((p) => p.included).length} included), ` +
				`${corpus.withoutNote.length} without note, schema ${corpus.version || "?"}, ` +
				`${citations ? citations.edges.length + " citation edges" : "no citations.json"}`
		);
		if (problems.length) console.warn("TagFlow Research:", problems);
		this.notify(this.state, problems);
		return this.state;
	}

	private notify(state: DataState | null, problems: string[]) {
		for (const fn of this.listeners) {
			if (state) fn(state);
		}
		if (!state) {
			for (const p of problems) new Notice(`TagFlow: ${p}`, 8000);
			this.emptyListeners.forEach((fn) => fn(problems));
		}
	}

	onFailure(fn: (problems: string[]) => void): () => void {
		this.emptyListeners.add(fn);
		return () => this.emptyListeners.delete(fn);
	}

	/** ZotFlow notes of the notes folder with parsed bodies (read only). */
	private async readNotes(project: string, wanted: (m: NoteMeta) => boolean): Promise<ParsedNote[]> {
		await this.metadataReady();
		const folder = normalizePath(this.settings.notesFolder);
		const prefix = folder === "/" || folder === "" ? "" : folder + "/";
		const out: ParsedNote[] = [];
		const library: LibraryEntry[] = [];
		const seen = new Set<string>();
		for (const f of this.app.vault.getMarkdownFiles()) {
			if (prefix && !f.path.startsWith(prefix)) continue;
			let fm = this.app.metadataCache.getFileCache(f)?.frontmatter as Record<string, unknown> | undefined;
			let text: string | null = null;
			if (!fm) {
				// Not indexed yet: read the frontmatter ourselves.
				text = await this.app.vault.cachedRead(f);
				fm = this.frontmatterOf(text);
			}
			const meta = noteMetaFromFrontmatter(f.path, fm, this.settings.readStatusField);
			if (meta) library.push(libraryEntry(meta));
			for (const c of collectionPathsOf(meta?.collections ?? [])) seen.add(c);
			if (!meta || !wanted(meta)) continue;
			text = text ?? (await this.app.vault.cachedRead(f));
			const body = parseSourceNoteBody(text);
			out.push({ meta, body, extraction: project ? findExtraction(body, project, this.yaml) : null });
		}
		this.libraryEntries = library;
		this.seenCollections = seen;
		return out;
	}

	private frontmatterOf(text: string): Record<string, unknown> | undefined {
		const m = /^---\n([\s\S]*?)\n---/.exec(text);
		if (!m) return undefined;
		try {
			const v = this.yaml.parse(m[1]);
			return v && typeof v === "object" ? (v as Record<string, unknown>) : undefined;
		} catch {
			return undefined;
		}
	}

	/** Wait (at most 20 s) until Obsidian has indexed the vault after startup. */
	private metadataReady(): Promise<void> {
		const mc = this.app.metadataCache as unknown as { resolved?: boolean; on(name: "resolved", cb: () => void): unknown; offref(ref: unknown): void };
		if (mc.resolved !== false) return Promise.resolve();
		return new Promise((resolve) => {
			const ref = mc.on("resolved", () => {
				mc.offref(ref);
				resolve();
			});
			window.setTimeout(resolve, 20000);
		});
	}

	private isNote(path: string): boolean {
		const folder = normalizePath(this.settings.notesFolder);
		return !!folder && path.startsWith(folder + "/") && path.endsWith(".md");
	}

	private watchedPaths(): string[] {
		return [
			normalizePath(this.settings.extractionPath),
			normalizePath(this.settings.projectPath),
			normalizePath(resolveConfigPath(this.settings)),
			normalizePath(resolveCitationsPath(this.settings)),
		];
	}

	private startWatching() {
		if (this.watching) return;
		this.watching = true;
		const onFile = (f: TAbstractFile, oldPath?: string) => {
			if (!this.state && !this.loading) return;
			const paths = this.watchedPaths();
			if (!paths.includes(f.path) && !(oldPath && paths.includes(oldPath))) return;
			const own =
				f.path === normalizePath(resolveConfigPath(this.settings)) ||
				f.path === normalizePath(this.settings.projectPath) ||
				f.path === normalizePath(resolveCitationsPath(this.settings));
			if (own && f instanceof TFile) {
				// ignore our own writes
				void this.app.vault.adapter.read(f.path).then((t) => {
					if (t !== this.lastConfigText && t !== this.lastProjectText && t !== this.lastCitationsText) this.reloadSoon();
				});
				return;
			}
			this.reloadSoon();
		};
		const { vault, metadataCache } = this.app;
		this.plugin.registerEvent(vault.on("modify", (f) => onFile(f)));
		this.plugin.registerEvent(vault.on("create", (f) => onFile(f)));
		this.plugin.registerEvent(vault.on("delete", (f) => onFile(f)));
		this.plugin.registerEvent(vault.on("rename", (f, old) => onFile(f, old)));
		this.plugin.registerEvent(
			metadataCache.on("changed", (f) => {
				if (this.state && this.isNote(f.path)) this.reloadSoon();
			})
		);
	}

	/** Paths the plugin must never write to. */
	private assertWritable(path: string) {
		const p = normalizePath(path);
		const forbidden = normalizePath(this.settings.extractionPath);
		if (p === forbidden || this.isNote(p) || p.startsWith(normalizePath(this.settings.notesFolder) + "/")) {
			throw new Error(`Write refused: ${p}`);
		}
		if (!/\.(json|csv|md|svg|png)$/.test(p)) throw new Error(`Write refused (file type): ${p}`);
	}

	private async writeConfigFile(path: string, config: TagflowConfig) {
		this.assertWritable(path);
		const text = serializeConfig(config);
		this.lastConfigText = text;
		await this.app.vault.adapter.write(path, text);
	}

	/** Save the configuration (presets, planned paper) and apply it. */
	async saveConfig(config: TagflowConfig) {
		if (!this.state) return;
		if (this.state.project) {
			const path = this.state.configPath;
			this.assertWritable(path);
			const project = { ...this.state.project, config };
			const prev = (await this.app.vault.adapter.exists(path)) ? await this.app.vault.adapter.read(path) : undefined;
			const text = renderProjectNote(project, this.yaml, prev, ["groups", "gaps", "planned", "presets", "matrix", "weights"]);
			this.lastProjectText = text;
			await this.app.vault.adapter.write(path, text);
			this.state.project = project;
		} else await this.writeConfigFile(this.state.configPath, config);
		this.state.config = config;
		const errors = applyGroups(this.state.corpus, config.groups);
		this.state.problems = this.state.problems.filter((p) => !p.startsWith("Config")).concat(errors);
		this.notify(this.state, []);
	}

	private derive(file: ParsedCitationFile, library: LibraryIndex, corpus: Corpus): Citations {
		const loaded = new Set(corpus.papers.map((p) => p.key));
		const included = new Set(corpus.papers.filter((p) => p.included).map((p) => p.key));
		return deriveCitations(file, library, loaded, included);
	}

	private http: Http = async (req) => {
		const r = await requestUrl({ url: req.url, method: req.method ?? "GET", body: req.body, headers: req.headers, throw: false });
		let json: unknown = null;
		try {
			json = r.json;
		} catch {
			json = null;
		}
		return { status: r.status, json };
	};

	private async writeCitations(store: CitationStore) {
		if (!this.state) return;
		const path = this.state.citationsPath;
		this.assertWritable(path);
		store.generated = new Date().toISOString().slice(0, 19) + "Z";
		const text = serializeStore(store);
		this.lastCitationsText = text;
		await this.app.vault.adapter.write(path, text);
		const file: ParsedCitationFile = { store, legacyEdges: null, generated: store.generated, errors: [] };
		this.state.citationFile = file;
		this.state.citations = this.derive(file, this.state.library, this.state.corpus);
		this.notify(this.state, []);
	}

	/**
	 * Fetch reference lists and citing works of the included papers (network,
	 * opt-in). "missing" only fetches papers without data; "all" refreshes everything.
	 */
	async fetchCitationData(mode: "missing" | "all", onProgress: (m: string) => void, cancelled: () => boolean): Promise<string> {
		const s = this.state;
		if (!s) throw new Error("No data loaded.");
		if (!this.settings.allowNetwork) throw new Error("Allow network access first (Settings → Zotero and network).");
		const store: CitationStore = s.citationFile?.store ? structuredClone(s.citationFile.store) : emptyStore();
		const targets: FetchTarget[] = s.corpus.papers
			.filter((p) => p.included && (mode === "all" || !store.papers[p.key]))
			.map((p) => {
				const e = p.note ? libraryEntry(p.note) : null;
				return { key: p.key, doi: e?.doi ?? "", arxiv: e?.arxiv ?? "", title: p.note?.title || p.title };
			});
		if (!targets.length) return "All papers already have citation data.";
		const day = new Date().toISOString().slice(0, 10);
		const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
		let res;
		try {
			res = await fetchCitations(targets, this.http, {
				s2Key: this.settings.s2ApiKey,
				openAlexKey: this.settings.openAlexKey,
				citedBy: true,
				today: day,
				sleep,
				onProgress,
				cancelled,
			});
		} catch (e) {
			if (e instanceof Cancelled) return "Cancelled.";
			throw e;
		}
		Object.assign(store.papers, res.papers);
		for (const k of Object.keys(res.papers)) delete store.unresolved[k];
		for (const k of res.unresolved) store.unresolved[k] = day;
		await this.writeCitations(store);
		const n = Object.keys(res.papers).length;
		return `Citations: ${n} of ${targets.length} papers fetched${res.unresolved.length ? `, ${res.unresolved.length} not found` : ""} (${res.requests} requests).`;
	}

	/** Dismiss or restore a snowballing candidate. */
	async setIgnored(id: string, ignored: boolean) {
		const s = this.state;
		if (!s?.citationFile?.store) return;
		const store = structuredClone(s.citationFile.store);
		store.ignored = store.ignored.filter((x) => x !== id);
		if (ignored) store.ignored.push(id);
		await this.writeCitations(store);
	}

	/**
	 * Add a paper to the project's inbox collection in Zotero, from a DOI,
	 * arXiv id or Semantic Scholar link, or from a snowballing candidate.
	 * Returns a message; throws if it cannot be added.
	 */
	async addPaper(input: string | Work): Promise<string> {
		const s = this.state;
		const p = s?.project;
		if (!s || !p) throw new Error("No project loaded.");
		if (!this.settings.allowNetwork || !this.settings.zoteroApiKey) {
			throw new Error("To add papers, allow network access and enter a Zotero API key (Settings → Zotero and network).");
		}
		if (!p.inbox) throw new Error('Set "inbox" in the project note frontmatter: the Zotero collection for new papers.');
		const work: Work | null = typeof input === "string" ? null : input;
		const id = work ? (work.s2 ?? (work.doi ? `DOI:${work.doi}` : work.arxiv ? `ARXIV:${work.arxiv}` : null)) : s2IdOfInput(input as string);
		if (!id) throw new Error("Not a DOI, arXiv id or Semantic Scholar link.");
		const meta = await fetchPaperMeta(id, this.http, { s2Key: this.settings.s2ApiKey, sleep: (ms) => new Promise((r) => window.setTimeout(r, ms)) });
		if (!meta) throw new Error(`Not found on Semantic Scholar: ${id}`);
		const known = s.library.match({ title: meta.title, doi: meta.doi, arxiv: meta.arxiv });
		if (known) throw new Error(`Already in the library: ${meta.title} (${known})`);
		const client = new ZoteroClient(this.settings.zoteroApiKey, p.library);
		const collection = p.collectionKeys?.[p.inbox] ?? (await client.ensureCollection(p.inbox));
		const key = await client.createItem(zoteroItem(meta, collection));
		const added: Work = work ?? { title: meta.title, doi: meta.doi || undefined, arxiv: meta.arxiv || undefined };
		this.addedWorks.add(workId(added));
		if (added.doi) this.addedWorks.add(`doi:${added.doi}`);
		if (added.arxiv) this.addedWorks.add(`arxiv:${added.arxiv}`);
		if (s) this.notify(s, []);
		runZotflowSync(this.app);
		return `Added to Zotero (${p.inbox}): ${meta.title} [${key}]`;
	}

	private favoriteSet(project: string): Set<string> {
		return new Set(this.settings.favorites[project] ?? []);
	}

	private applyFavorites(corpus: Corpus, project: string) {
		const fav = this.favoriteSet(project);
		for (const p of corpus.papers) {
			const v = fav.has(p.key) ? ["favorite"] : [];
			p.raw.favorite = p.values.favorite = v;
			p.match.favorite = new Set(v);
		}
	}

	isFavorite(key: string): boolean {
		return this.favoriteSet(this.state?.project?.name ?? "").has(key);
	}

	/** Mark or unmark a paper as favourite (stored in the plugin data, per project). */
	async toggleFavorite(key: string): Promise<void> {
		if (!this.state) return;
		const project = this.state.project?.name ?? "";
		const fav = this.favoriteSet(project);
		if (fav.has(key)) fav.delete(key);
		else fav.add(key);
		this.settings.favorites = { ...this.settings.favorites, [project]: [...fav] };
		await this.plugin.saveData(this.settings);
		this.applyFavorites(this.state.corpus, project);
		this.notify(this.state, []);
	}

	/**
	 * Learn the Zotero key of each collection path of the project, and follow
	 * a renamed or moved collection to its new path. Asks Zotero only when a
	 * key is missing or a path is in no ZotFlow note, once per case and session.
	 */
	private async checkCollectionKeys(project: Project, path: string): Promise<void> {
		if (!this.settings.allowNetwork || !this.settings.zoteroApiKey) return;
		const check = pathsToCheck(project, this.seenCollections);
		const id = `${path}|${project.library}|${check.join("|")}`;
		if (!check.length || this.checkedCollections.has(id)) return;
		this.checkedCollections.add(id);
		try {
			const client = new ZoteroClient(this.settings.zoteroApiKey, project.library);
			const zotero = new Map((await client.collections()).map((c) => [c.key, c.path]));
			const r = reconcileCollections(project, zotero);
			if (!r.changed) return;
			const prev = await this.app.vault.adapter.read(path);
			if (prev !== this.lastProjectText) return; // edited meanwhile: the next load checks again
			const text = renderProjectNote(r.project, this.yaml, prev, []);
			this.lastProjectText = text;
			await this.app.vault.adapter.write(path, text);
			if (r.renamed.length) {
				new Notice(`TagFlow: collection renamed in Zotero, project note updated:\n${r.renamed.map((x) => `${x.from} → ${x.to}`).join("\n")}`, 10000);
				await this.reload();
			}
		} catch (e) {
			console.warn("TagFlow Research: collection keys not checked:", e);
		}
	}

	/**
	 * Save schema and/or criteria of the project note (frontmatter follows the
	 * schema version), then reload, since the schema changes the whole corpus.
	 */
	async saveProject(project: Project, sections: Section[]): Promise<void> {
		if (!this.state?.project) throw new Error("No project loaded.");
		const path = this.state.configPath;
		this.assertWritable(path);
		const prev = (await this.app.vault.adapter.exists(path)) ? await this.app.vault.adapter.read(path) : undefined;
		const text = renderProjectNote(project, this.yaml, prev, sections);
		this.lastProjectText = text;
		await this.app.vault.adapter.write(path, text);
		await this.reload();
	}

	/**
	 * Write the extraction of one paper to Zotero (update its TagFlow note, or
	 * create it). Refuses if the note changed in Zotero since it was synced.
	 */
	async saveExtraction(key: string, record: ExtractionRecord): Promise<void> {
		const s = this.state;
		const p = s?.project;
		if (!s || !p) throw new Error("No project loaded.");
		if (!this.settings.allowNetwork || !this.settings.zoteroApiKey) {
			throw new Error("To save to Zotero, allow network access and enter an API key (Settings → Zotero and network).");
		}
		const client = new ZoteroClient(this.settings.zoteroApiKey, p.library);
		const html = extractionNoteHtml(p.name, record, p.schema, this.yaml);
		const ex = s.notes.get(key)?.extraction;
		if (ex?.noteKey) {
			const item = await client.getItem(ex.noteKey);
			const remoteYaml = yamlFromNoteHtml(String(item.data.note ?? ""));
			const remote = remoteYaml === null ? null : parseExtractionBlock(this.yaml.parse(remoteYaml)).record;
			const base = this.pendingEdits.get(key) ?? (ex.record && !s.pending.has(key) ? ex.record : null);
			if (!remote || !base || !sameRecord(remote, base)) {
				throw new Error("The extraction note was changed in Zotero and is not synced yet. Sync ZotFlow first, then edit again.");
			}
			await client.updateNote(ex.noteKey, html, item.version);
		} else {
			if (s.pending.has(key) || this.created.has(key)) throw new Error("The new extraction note is not synced yet. Sync ZotFlow first.");
			const res = await client.createNotes([{ parentKey: key, html }]);
			this.created.add(key);
			if (res.failed.length) throw new Error(res.failed[0].message);
		}
		this.pendingEdits.set(key, record);
		await this.reload();
		runZotflowSync(this.app);
	}

	/** Read AI screening results from a JSON file in the vault. */
	async readAiScreenings(path: string): Promise<{ screenings: Map<string, AiScreening>; titles: Map<string, string> }> {
		const json: unknown = JSON.parse(await this.app.vault.adapter.read(normalizePath(path)));
		return { screenings: aiScreeningsFromJson(json), titles: titlesFromJson(json) };
	}

	/** Which extraction notes get the AI screening, which are unchanged or cannot be written. */
	planAiScreening(screenings: Map<string, AiScreening>, titles: Map<string, string> = new Map()): AiScreeningPlan {
		const plan: AiScreeningPlan = { update: [], unchanged: [], notSynced: [], withoutNote: [], unmatched: [], remapped: 0 };
		const s = this.state;
		if (!s) return plan;
		const targets = [...s.notes.values()].map((n) => ({ key: n.meta.zoteroKey, title: n.meta.title, attachments: n.body.attachments.map((a) => a.name) }));
		const { resolved, unresolved } = resolveScreeningKeys(screenings, targets, titles);
		plan.unmatched = unresolved;
		for (const [key, { ai, from }] of resolved) {
			if (from !== key) plan.remapped++;
			const ex = s.notes.get(key)?.extraction;
			if (!ex?.record || !ex.noteKey) plan.withoutNote.push(key);
			else if (s.pending.has(key) || this.created.has(key)) plan.notSynced.push(key);
			else if (sameAiScreening(ex.record.aiScreening ?? null, ai)) plan.unchanged.push(key);
			else plan.update.push({ key, noteKey: ex.noteKey, record: { ...ex.record, aiScreening: ai } });
		}
		return plan;
	}

	/**
	 * Write the AI screening into the TagFlow notes in Zotero. Only the
	 * ai_screening section changes; a note that changed in Zotero since the
	 * last sync is skipped. Reloads and starts the ZotFlow sync at the end.
	 */
	async writeAiScreening(items: AiScreeningPlan["update"], onProgress?: (done: number) => void): Promise<{ written: string[]; failed: { key: string; message: string }[] }> {
		const s = this.state;
		const p = s?.project;
		if (!s || !p) throw new Error("No project loaded.");
		if (!this.settings.allowNetwork || !this.settings.zoteroApiKey) {
			throw new Error("To write to Zotero, allow network access and enter an API key (Settings → Zotero and network).");
		}
		const client = new ZoteroClient(this.settings.zoteroApiKey, p.library);
		const access = await client.checkAccess();
		if (!access.write) throw new Error(`The key has no write access to ${p.library}.`);
		const written: string[] = [];
		const failed: { key: string; message: string }[] = [];
		let done = 0;
		for (const it of items) {
			try {
				const base = s.notes.get(it.key)?.extraction?.record;
				const item = await client.getItem(it.noteKey);
				const remoteYaml = yamlFromNoteHtml(String(item.data.note ?? ""));
				const remote = remoteYaml === null ? null : parseExtractionBlock(this.yaml.parse(remoteYaml)).record;
				if (!remote || !base || !sameRecord(remote, base)) throw new Error("note changed in Zotero, sync ZotFlow first");
				await client.updateNote(it.noteKey, extractionNoteHtml(p.name, it.record, p.schema, this.yaml), item.version);
				this.pendingEdits.set(it.key, it.record);
				written.push(it.key);
			} catch (e) {
				failed.push({ key: it.key, message: e instanceof Error ? e.message : String(e) });
			}
			onProgress?.(++done);
		}
		if (written.length) {
			await this.reload();
			runZotflowSync(this.app);
		}
		return { written, failed };
	}

	/** Export folder: "Export" next to the project note (or the configuration). */
	exportFolder(): string {
		const cfg = this.state?.configPath ?? "";
		const dir = cfg.includes("/") ? cfg.slice(0, cfg.lastIndexOf("/")) : "";
		return normalizePath(dir ? `${dir}/${EXPORT_FOLDER}` : EXPORT_FOLDER);
	}

	private async exportPath(fileName: string): Promise<string> {
		const dir = this.exportFolder();
		const path = normalizePath(`${dir}/${fileName}`);
		this.assertWritable(path);
		const adapter = this.app.vault.adapter;
		if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
		return path;
	}

	/** Write a file into the export folder. Returns its path. */
	async writeExport(fileName: string, content: string): Promise<string> {
		const path = await this.exportPath(fileName);
		await this.app.vault.adapter.write(path, content);
		return path;
	}

	async writeExportBinary(fileName: string, data: ArrayBuffer): Promise<string> {
		const path = await this.exportPath(fileName);
		await this.app.vault.adapter.writeBinary(path, data);
		return path;
	}

	/** Data for blocks and the static export. */
	reportData(): ReportData | null {
		const s = this.state;
		if (!s) return null;
		return { corpus: s.corpus, config: s.config, projectName: s.project?.name ?? "TagFlow", thinThreshold: this.settings.thinThreshold };
	}

	/** Static export of the active project (overview, paper list, timeline). Returns the written paths. */
	async exportProject(today = new Date().toISOString().slice(0, 10)): Promise<string[]> {
		const data = this.reportData();
		if (!data) throw new Error("No project loaded.");
		const files = buildStaticExport(data, (f, v) => valueLabel(this.state, f, v), today);
		const out: string[] = [];
		for (const f of files) out.push(await this.writeExport(f.name, f.content));
		return out;
	}
}

export interface AiScreeningPlan {
	update: { key: string; noteKey: string; record: ExtractionRecord }[];
	unchanged: string[];
	/** Extraction note written but not yet synced back by ZotFlow. */
	notSynced: string[];
	/** Paper found, but without extraction note. */
	withoutNote: string[];
	/** Keys of the file that match no paper (by key, attachment name or title). */
	unmatched: string[];
	/** Found through the attachment name or the title instead of the key. */
	remapped: number;
}
