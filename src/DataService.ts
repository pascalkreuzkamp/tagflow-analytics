import { Notice, TAbstractFile, TFile, debounce, normalizePath, parseYaml, stringifyYaml } from "obsidian";
import type TagFlowPlugin from "../main";
import { Citations, parseCitations } from "./data/citations";
import { defaultConfig, parseConfig, serializeConfig } from "./data/config";
import { ExtractionRecord, LegacyEntry, inferLegacySchema, legacyEntries, sameRecord } from "./data/extraction";
import { ZoteroClient } from "./zotero/ZoteroClient";
import { extractionNoteHtml, yamlFromNoteHtml } from "./zotero/notes";
import { runZotflowSync } from "./zotero/sync";
import { parseExtractionBlock } from "./data/extraction";
import { applySchema } from "./data/fields";
import { buildProjectCorpus, noteMetaFromFrontmatter } from "./data/loader";
import { Project, Section, Yaml, parseProjectNote, renderProjectNote } from "./data/project";
import type { ProjectSchema } from "./data/schema";
import { ParsedNote, assembleEntries, findExtraction, membership, parseSourceNoteBody } from "./data/zotflow";
import { applyGroups } from "./data/query";
import { resolveCitationsPath, resolveConfigPath } from "./settings";
import type { Corpus, NoteMeta, TagflowConfig } from "./types";

export interface DataState {
	corpus: Corpus;
	config: TagflowConfig;
	citations: Citations | null;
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

		const citationsPath = normalizePath(resolveCitationsPath(this.settings));
		let citations: Citations | null = null;
		if (await adapter.exists(citationsPath)) {
			const parsed = parseCitations(await adapter.read(citationsPath), new Set(corpus.papers.map((p) => p.key)));
			citations = parsed.citations;
			problems.push(...parsed.errors);
		}

		const notes = new Map(parsedNotes.map((n) => [n.meta.zoteroKey, n]));
		this.state = { corpus, config, citations, problems, configPath, citationsPath, project, schema, notes, legacy, pending: new Set(this.pendingEdits.keys()) };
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
			if (!meta || !wanted(meta)) continue;
			text = text ?? (await this.app.vault.cachedRead(f));
			const body = parseSourceNoteBody(text);
			out.push({ meta, body, extraction: project ? findExtraction(body, project, this.yaml) : null });
		}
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
			const own = f.path === normalizePath(resolveConfigPath(this.settings)) || f.path === normalizePath(this.settings.projectPath);
			if (own && f instanceof TFile) {
				// ignore our own writes
				void this.app.vault.adapter.read(f.path).then((t) => {
					if (t !== this.lastConfigText && t !== this.lastProjectText) this.reloadSoon();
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
		if (!/\.(json|csv|md)$/.test(p)) throw new Error(`Write refused (file type): ${p}`);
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

	/** Write an export file next to the configuration. Returns its path. */
	async writeExport(fileName: string, content: string): Promise<string> {
		const dir = this.state?.configPath.includes("/") ? this.state.configPath.slice(0, this.state.configPath.lastIndexOf("/")) : "";
		const path = normalizePath(dir ? `${dir}/${fileName}` : fileName);
		this.assertWritable(path);
		await this.app.vault.adapter.write(path, content);
		return path;
	}
}
