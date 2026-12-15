/**
 * Collection keys: the project note names its Zotero collections by path
 * (that is what ZotFlow writes into the notes), and remembers the stable
 * Zotero key of each path in `collection-keys`. When a collection is renamed
 * or moved in Zotero, the key finds its new path. Pure module.
 */
import type { Project } from "./project";

const clean = (p: string) => p.replace(/^\/+|\/+$/g, "");

/** Every collection path the project names: collection, context collections, inbox. */
export function projectPaths(p: Project): string[] {
	const all = [p.collection, ...(p.context ?? []).map((c) => c.collection), p.inbox ?? ""].map(clean).filter(Boolean);
	return [...new Set(all)];
}

/** Paths whose key is unknown, or that no ZotFlow note is in (maybe renamed). Empty: nothing to look up. */
export function pathsToCheck(p: Project, seen: Set<string>): string[] {
	const keys = p.collectionKeys ?? {};
	// The inbox may be empty, so only a missing key counts for it.
	const inbox = clean(p.inbox ?? "");
	return projectPaths(p).filter((path) => !keys[path] || (path !== inbox && seen.size > 0 && !seen.has(path)));
}

export interface Reconciled {
	project: Project;
	renamed: { from: string; to: string }[];
	/** Paths that are not in Zotero and whose key is unknown or gone. */
	missing: string[];
	/** True if the project note has to be written. */
	changed: boolean;
}

/**
 * Bring the project's paths in line with Zotero (`zotero`: collection key →
 * path): a known key gives the current path, a known path gives its key.
 * Keys of paths the project no longer names are dropped.
 */
export function reconcileCollections(p: Project, zotero: Map<string, string>): Reconciled {
	const byPath = new Map([...zotero].map(([k, path]) => [path, k]));
	const old = p.collectionKeys ?? {};
	const keys: Record<string, string> = {};
	const rename = new Map<string, string>();
	const missing: string[] = [];
	for (const path of projectPaths(p)) {
		const k = old[path];
		const now = k ? zotero.get(k) : undefined;
		if (k && now !== undefined) {
			keys[now] = k;
			if (now !== path) rename.set(path, now);
		} else if (byPath.has(path)) {
			keys[path] = byPath.get(path) as string;
		} else {
			if (k) keys[path] = k;
			missing.push(path);
		}
	}
	const to = (path: string) => rename.get(clean(path)) ?? path;
	const project: Project = {
		...p,
		collection: to(p.collection),
		context: p.context?.map((c) => ({ ...c, collection: to(c.collection) })),
		inbox: p.inbox === undefined ? undefined : to(p.inbox),
		collectionKeys: keys,
	};
	const sameKeys = JSON.stringify(Object.entries(keys).sort()) === JSON.stringify(Object.entries(old).sort());
	return {
		project,
		renamed: [...rename].map(([from, to]) => ({ from, to })),
		missing,
		changed: rename.size > 0 || !sameKeys,
	};
}
