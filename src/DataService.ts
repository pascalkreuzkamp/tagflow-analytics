import { Notice, TAbstractFile, TFile, debounce, normalizePath } from "obsidian";
import type TagFlowPlugin from "../main";
import { Citations, parseCitations } from "./data/citations";
import { defaultConfig, parseConfig, serializeConfig } from "./data/config";
import { buildCorpus, noteMetaFromFrontmatter } from "./data/loader";
import { applyGroups } from "./data/query";
import { resolveCitationsPath, resolveConfigPath } from "./settings";
import type { Corpus, NoteMeta, TagflowConfig } from "./types";

export interface DataState {
	corpus: Corpus;
	config: TagflowConfig;
	citations: Citations | null;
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
		if (!(await adapter.exists(extractionPath))) {
			problems.push(`Extraktionsdatei nicht gefunden: ${extractionPath}`);
			this.state = null;
			this.notify(null, problems);
			return null;
		}
		let json: unknown;
		try {
			json = JSON.parse(await adapter.read(extractionPath));
		} catch (e) {
			problems.push(`Extraktionsdatei ist kein gültiges JSON: ${e instanceof Error ? e.message : String(e)}`);
			this.state = null;
			this.notify(null, problems);
			return null;
		}

		const corpus = buildCorpus(json, this.readNotes(), {
			includeExcluded: this.settings.showExcluded,
			tagNamespaces: this.settings.tagFacet ? this.settings.tagNamespaces : [],
		});
		problems.push(...corpus.warnings);

		const configPath = normalizePath(resolveConfigPath(this.settings));
		let config: TagflowConfig;
		if (await adapter.exists(configPath)) {
			const text = await adapter.read(configPath);
			this.lastConfigText = text;
			const parsed = parseConfig(text);
			config = parsed.config;
			problems.push(...parsed.errors.map((e) => `Konfiguration: ${e}`));
		} else {
			config = defaultConfig();
			try {
				await this.writeConfigFile(configPath, config);
				new Notice(`TagFlow: Konfiguration angelegt: ${configPath}`);
			} catch (e) {
				problems.push(`Konfiguration konnte nicht angelegt werden: ${e instanceof Error ? e.message : String(e)}`);
			}
		}
		problems.push(...applyGroups(corpus, config.groups).map((e) => `Konfiguration: ${e}`));

		const citationsPath = normalizePath(resolveCitationsPath(this.settings));
		let citations: Citations | null = null;
		if (await adapter.exists(citationsPath)) {
			const parsed = parseCitations(await adapter.read(citationsPath), new Set(corpus.papers.map((p) => p.key)));
			citations = parsed.citations;
			problems.push(...parsed.errors);
		}

		this.state = { corpus, config, citations, problems, configPath, citationsPath };
		console.info(
			`TagFlow Research: ${corpus.papers.length} Paper geladen (${corpus.papers.filter((p) => p.included).length} eingeschlossen), ` +
				`${corpus.withoutNote.length} ohne Notiz, Schema ${corpus.version || "?"}, ` +
				`${citations ? citations.edges.length + " Zitatkanten" : "keine citations.json"}`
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

	private readNotes(): NoteMeta[] {
		const folder = normalizePath(this.settings.notesFolder);
		const prefix = folder === "/" || folder === "" ? "" : folder + "/";
		const out: NoteMeta[] = [];
		for (const f of this.app.vault.getMarkdownFiles()) {
			if (prefix && !f.path.startsWith(prefix)) continue;
			const fm = this.app.metadataCache.getFileCache(f)?.frontmatter as Record<string, unknown> | undefined;
			const meta = noteMetaFromFrontmatter(f.path, fm, this.settings.readStatusField);
			if (meta) out.push(meta);
		}
		return out;
	}

	private isNote(path: string): boolean {
		const folder = normalizePath(this.settings.notesFolder);
		return !!folder && path.startsWith(folder + "/") && path.endsWith(".md");
	}

	private watchedPaths(): string[] {
		return [
			normalizePath(this.settings.extractionPath),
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
			if (f.path === normalizePath(resolveConfigPath(this.settings)) && f instanceof TFile) {
				// ignore our own writes
				void this.app.vault.adapter.read(f.path).then((t) => {
					if (t !== this.lastConfigText) this.reloadSoon();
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
			throw new Error(`Schreiben verweigert: ${p}`);
		}
		if (!/\.(json|csv|md)$/.test(p)) throw new Error(`Schreiben verweigert (Dateityp): ${p}`);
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
		await this.writeConfigFile(this.state.configPath, config);
		this.state.config = config;
		const errors = applyGroups(this.state.corpus, config.groups);
		this.state.problems = this.state.problems.filter((p) => !p.startsWith("Konfiguration")).concat(errors);
		this.notify(this.state, []);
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
