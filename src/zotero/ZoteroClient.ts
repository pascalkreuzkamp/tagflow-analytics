import { requestUrl } from "obsidian";
import { chunks, libraryPrefix } from "./notes";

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
		if (!p) throw new Error(`Unbekannte Bibliothek „${library}“ (erwartet group:<id> oder user:<id>)`);
		this.prefix = p;
	}

	private headers(extra: Record<string, string> = {}) {
		return { "Zotero-API-Key": this.apiKey, "Zotero-API-Version": "3", "Content-Type": "application/json", ...extra };
	}

	/** Check the key: returns the access it has for this library. */
	async checkAccess(): Promise<{ read: boolean; write: boolean }> {
		const r = await requestUrl({ url: `${API}/keys/current`, headers: this.headers(), throw: false });
		if (r.status !== 200) throw new Error(`API-Schlüssel ungültig (HTTP ${r.status})`);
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

	async getItem(key: string): Promise<{ version: number; data: Record<string, unknown> }> {
		const r = await requestUrl({ url: `${API}/${this.prefix}/items/${key}`, headers: this.headers(), throw: false });
		if (r.status !== 200) throw new Error(`Item ${key} nicht lesbar (HTTP ${r.status})`);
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
		if (r.status === 412) throw new ZoteroConflict(`Notiz ${key} wurde inzwischen geändert`);
		if (r.status !== 204) throw new Error(`Notiz ${key} nicht gespeichert (HTTP ${r.status}: ${r.text.slice(0, 200)})`);
		return Number(r.headers["last-modified-version"] ?? version);
	}
}

function writeToken(): string {
	const a = new Uint8Array(16);
	crypto.getRandomValues(a);
	return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
