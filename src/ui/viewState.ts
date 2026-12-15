/**
 * Copy saved view settings onto an object: only keys it already has, and
 * only values of the same type (null counts as matching string fields), so
 * an old or hand-edited view cannot break a tab.
 */
export function assignViewState<T extends object>(target: T, keys: (keyof T & string)[], state: Record<string, unknown>): string[] {
	const changed: string[] = [];
	const t = target as Record<string, unknown>;
	for (const k of keys) {
		if (!(k in state)) continue;
		const cur = t[k];
		const v = state[k];
		const same = v === null ? cur === null || typeof cur === "string" : cur === null ? typeof v === "string" : typeof v === typeof cur && Array.isArray(v) === Array.isArray(cur);
		if (!same || (typeof v === "number" && !Number.isFinite(v))) continue;
		t[k] = Array.isArray(v) ? [...v] : typeof v === "object" && v !== null ? { ...(v as object) } : v;
		changed.push(k);
	}
	return changed;
}

export function pickViewState<T extends object>(source: T, keys: (keyof T & string)[]): Record<string, unknown> {
	const s = source as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	for (const k of keys) {
		const v = s[k];
		out[k] = Array.isArray(v) ? [...v] : typeof v === "object" && v !== null ? JSON.parse(JSON.stringify(v)) : v;
	}
	return out;
}
