import { requestUrl } from "obsidian";
import { chunks, libraryPrefix } from "./notes";
import { collectionPaths } from "./item";

const API = "https://api.zotero.org";

export interface NewNote {
	parentKey: string;
	html: string;
	tags?: string[];
}

export interface WriteResult {
	created: { parentKey: string; key: string }[];
	failed: { parentKey: string; message: string }[];
}

export class ZoteroConflict extends Error {}

/**
 * Minimal Zotero Web API client (https://www.zotero.org/support/dev/web_api/v3/write_requests).
 * Only used after the user enabled network access and entered an API key.
 */
export class ZoteroClient {
	private prefix: string;

	constructor(private apiKey: string, library: string) {
		const p = libraryPrefix(library);
		if (!p) throw new Error(`Unknown library "${library}" (expected group:<id> or user:<id>)`);
		this.prefix = p;
	}

	private headers(extra: Record<string, string> = {}) {
		return { "Zotero-API-Key": this.apiKey, "Zotero-API-Version": "3", "Content-Type": "application/json", ...extra };
	}

	/** Check the key: returns the access it has for this library. */
	async checkAccess(): Promise<{ read: boolean; write: boolean }> {
		const r = await requestUrl({ url: `${API}/keys/current`, headers: this.headers(), throw: false });
		if (r.status !== 200) throw new Error(`API key invalid (HTTP ${r.status})`);
		const access = (r.json as { access?: Record<string, unknown> }).access ?? {};
		const [kind, id] = this.prefix.split("/");
		if (kind === "users") {
			const user = (access.user ?? {}) as Record<string, boolean>;
			return { read: !!user.library, write: !!user.write };
		}
		const groups = (access.groups ?? {}) as Record<string, Record<string, boolean>>;
		const g = groups[id] ?? groups.all ?? {};
		return { read: !!g.library, write: !!g.write };
	}

	/** Create child notes, 50 per request. */
	async createNotes(notes: NewNote[], onProgress?: (done: number) => void): Promise<WriteResult> {
		const result: WriteResult = { created: [], failed: [] };
		let done = 0;
		for (const batch of chunks(notes, 50)) {
			const body = batch.map((n) => ({
				itemType: "note",
				parentItem: n.parentKey,
				note: n.html,
				tags: (n.tags ?? []).map((tag) => ({ tag })),
				collections: [],
				relations: {},
			}));
			const r = await requestUrl({
				url: `${API}/${this.prefix}/items`,
				method: "POST",
				headers: this.headers({ "Zotero-Write-Token": writeToken() }),
				body: JSON.stringify(body),
				throw: false,
			});
			if (r.status !== 200) {
				for (const n of batch) result.failed.push({ parentKey: n.parentKey, message: `HTTP ${r.status}: ${r.text.slice(0, 200)}` });
			} else {
				const json = r.json as { successful?: Record<string, { key: string }>; failed?: Record<string, { message: string }> };
				for (const [i, v] of Object.entries(json.successful ?? {})) result.created.push({ parentKey: batch[Number(i)].parentKey, key: v.key });
				for (const [i, v] of Object.entries(json.failed ?? {})) result.failed.push({ parentKey: batch[Number(i)].parentKey, message: v.message });
			}
			done += batch.length;
			onProgress?.(done);
		}
		return result;
	}

	/** All collections of the library with their paths. */
	async collections(): Promise<{ key: string; name: string; parent: string | null; path: string }[]> {
		const list: { key: string; name: string; parent: string | null }[] = [];
		for (let start = 0; start < 20000; start += 100) {
			const r = await requestUrl({ url: `${API}/${this.prefix}/collections?limit=100&start=${start}`, headers: this.headers(), throw: false });
			if (r.status !== 200) throw new Error(`Collections not readable (HTTP ${r.status})`);
			const page = r.json as { key: string; data: { name: string; parentCollection: string | false } }[];
			for (const c of page) list.push({ key: c.key, name: c.data.name, parent: c.data.parentCollection || null });
			if (page.length < 100) break;
		}
		const paths = collectionPaths(list);
		return list.map((c) => ({ ...c, path: paths.get(c.key) ?? c.name }));
	}

	/** Key of the collection at `path` ("a/b/c"); creates the last level if only it is missing. */
	async ensureCollection(path: string): Promise<string> {
		const want = path.replace(/^\/+|\/+$/g, "");
		const all = await this.collections();
		const hit = all.find((c) => c.path === want);
		if (hit) return hit.key;
		const cut = want.lastIndexOf("/");
		const parentPath = cut < 0 ? "" : want.slice(0, cut);
		const parent = parentPath ? all.find((c) => c.path === parentPath) : null;
		if (parentPath && !parent) throw new Error(`Collection "${parentPath}" not found in Zotero`);
		const r = await requestUrl({
			url: `${API}/${this.prefix}/collections`,
			method: "POST",
			headers: this.headers({ "Zotero-Write-Token": writeToken() }),
			body: JSON.stringify([{ name: want.slice(cut + 1), parentCollection: parent?.key ?? false }]),
			throw: false,
		});
		const key = (r.json as { successful?: Record<string, { key: string }> })?.successful?.["0"]?.key;
		if (r.status !== 200 || !key) throw new Error(`Collection "${want}" not created (HTTP ${r.status})`);
		return key;
	}

	/** Create one item; returns its key. */
	async createItem(data: Record<string, unknown>): Promise<string> {
		const r = await requestUrl({
			url: `${API}/${this.prefix}/items`,
			method: "POST",
			headers: this.headers({ "Zotero-Write-Token": writeToken() }),
			body: JSON.stringify([data]),
			throw: false,
		});
		const json = r.json as { successful?: Record<string, { key: string }>; failed?: Record<string, { message: string }> };
		const key = json?.successful?.["0"]?.key;
		if (r.status !== 200 || !key) throw new Error(`Item not created: ${json?.failed?.["0"]?.message ?? `HTTP ${r.status}`}`);
		return key;
	}

	async getItem(key: string): Promise<{ version: number; data: Record<string, unknown> }> {
		const r = await requestUrl({ url: `${API}/${this.prefix}/items/${key}`, headers: this.headers(), throw: false });
		if (r.status !== 200) throw new Error(`Item ${key} not readable (HTTP ${r.status})`);
		const j = r.json as { version: number; data: Record<string, unknown> };
		return { version: j.version, data: j.data };
	}

	/** Replace the HTML of a note; fails with ZoteroConflict if it changed since `version`. */
	async updateNote(key: string, html: string, version: number): Promise<number> {
		const r = await requestUrl({
			url: `${API}/${this.prefix}/items/${key}`,
			method: "PATCH",
			headers: this.headers({ "If-Unmodified-Since-Version": String(version) }),
			body: JSON.stringify({ note: html }),
			throw: false,
		});
		if (r.status === 412) throw new ZoteroConflict(`Note ${key} was changed in the meantime`);
		if (r.status !== 204) throw new Error(`Note ${key} not saved (HTTP ${r.status}: ${r.text.slice(0, 200)})`);
		return Number(r.headers["last-modified-version"] ?? version);
	}
}

function writeToken(): string {
	const a = new Uint8Array(16);
	crypto.getRandomValues(a);
	return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
