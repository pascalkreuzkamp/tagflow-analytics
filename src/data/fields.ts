/**
 * Registry of the dimensions the plugin knows. Field ids are the keys of
 * extraction_all.json where one exists; derived fields have own ids.
 */

export interface FieldDef {
	id: string;
	/** Short code shown in the UI and accepted in queries, e.g. "D8a". */
	short: string;
	label: string;
	/** Shown as a facet in the filter panel. */
	facet: boolean;
	/** Selectable as matrix row/column and graph dimension. */
	matrix: boolean;
}

export const FIELDS: FieldDef[] = [
	{ id: "topic", short: "Thema", label: "Thema", facet: true, matrix: true },
	{ id: "reading", short: "Lesestatus", label: "Lesestatus", facet: true, matrix: true },
	{ id: "axes", short: "Achsen", label: "Achsen", facet: true, matrix: true },
	{ id: "group", short: "Gruppen", label: "Gruppen", facet: true, matrix: true },
	{ id: "D1_model_class", short: "D1", label: "Modellklasse", facet: true, matrix: true },
	{ id: "D2_encoder", short: "D2", label: "Encoder", facet: true, matrix: true },
	{ id: "D3_planner", short: "D3", label: "Planer", facet: true, matrix: true },
	{ id: "D4_efficiency_method", short: "D4", label: "Effizienzmethode", facet: true, matrix: true },
	{ id: "D5_module", short: "D5", label: "Modul", facet: true, matrix: true },
	{ id: "D6_reported", short: "D6", label: "Stärke berichtet", facet: true, matrix: true },
	{ id: "D7_shift", short: "D7", label: "Verschiebung", facet: true, matrix: true },
	{ id: "D8_efficiency_hardware", short: "D8a", label: "Hardware (Kosten)", facet: true, matrix: true },
	{ id: "D8_success_setting", short: "D8b", label: "Setting (Erfolg)", facet: true, matrix: true },
	{ id: "D9_measurement_levels", short: "D9", label: "Messebene", facet: true, matrix: true },
	{ id: "D10_metrics", short: "D10", label: "Metriken", facet: false, matrix: false },
	{ id: "D11_calibration_data", short: "D11", label: "Kalibrierdaten", facet: true, matrix: true },
	{ id: "D12_environment_categories", short: "D12", label: "Umgebungskategorie", facet: true, matrix: true },
	{ id: "D12_environments", short: "D12e", label: "Umgebungen", facet: false, matrix: false },
	{ id: "D13_research_type", short: "D13", label: "Forschungstyp", facet: true, matrix: true },
	{ id: "D14_reported", short: "D14", label: "Statistik berichtet", facet: true, matrix: true },
	{ id: "D15_code", short: "D15", label: "Code", facet: true, matrix: true },
	{ id: "D16_task_drives_compression", short: "D16", label: "Task-getrieben", facet: true, matrix: true },
	{ id: "X_efficiency_x_robustness", short: "X1", label: "Effizienz × Shift", facet: true, matrix: true },
	{ id: "X_compression_vs_success_proxy", short: "X2", label: "Proxy für Erfolg", facet: true, matrix: true },
	{ id: "review_status", short: "Status", label: "Review-Status", facet: true, matrix: true },
	{ id: "source", short: "Quelle", label: "Quelle", facet: true, matrix: true },
	{ id: "year", short: "Jahr", label: "Jahr", facet: true, matrix: true },
	{ id: "inclusion", short: "Einschluss", label: "Einschluss", facet: true, matrix: false },
	{ id: "tags", short: "Tags", label: "Zotero-Tags", facet: true, matrix: true },
];

export const FIELD_BY_ID = new Map(FIELDS.map((f) => [f.id, f]));

/** Extraction keys that hold a list or a scalar of categorical values. */
export const EXTRACTION_VALUE_FIELDS = [
	"D1_model_class",
	"D2_encoder",
	"D3_planner",
	"D4_efficiency_method",
	"D5_module",
	"D7_shift",
	"D8_efficiency_hardware",
	"D8_success_setting",
	"D9_measurement_levels",
	"D10_metrics",
	"D11_calibration_data",
	"D12_environments",
	"D12_environment_categories",
	"D13_research_type",
	"D15_code",
	"D16_task_drives_compression",
	"X_efficiency_x_robustness",
	"X_compression_vs_success_proxy",
	"axes",
] as const;

const ALIASES: Record<string, string> = {
	topic: "topic",
	thema: "topic",
	cluster: "topic",
	axes: "axes",
	group: "group",
	D1: "D1_model_class",
	D2: "D2_encoder",
	D3: "D3_planner",
	D4: "D4_efficiency_method",
	D5: "D5_module",
	D6: "D6_reported",
	D7: "D7_shift",
	D8a: "D8_efficiency_hardware",
	D8b: "D8_success_setting",
	D9: "D9_measurement_levels",
	D10: "D10_metrics",
	D11: "D11_calibration_data",
	D12: "D12_environment_categories",
	D12cat: "D12_environment_categories",
	D12e: "D12_environments",
	D13: "D13_research_type",
	D14: "D14_reported",
	D15: "D15_code",
	D16: "D16_task_drives_compression",
	X1: "X_efficiency_x_robustness",
	X2: "X_compression_vs_success_proxy",
	review_status: "review_status",
	source: "source",
	year: "year",
	inclusion: "inclusion",
	tags: "tags",
	reading: "reading",
	read_status: "reading",
};

/** Resolve a field name or alias (case-insensitive for aliases) to its canonical id, or null. */
export function resolveField(name: string): string | null {
	if (FIELD_BY_ID.has(name)) return name;
	if (ALIASES[name]) return ALIASES[name];
	const lower = name.toLowerCase();
	for (const [alias, id] of Object.entries(ALIASES)) {
		if (alias.toLowerCase() === lower) return id;
	}
	return null;
}

export function fieldLabel(id: string): string {
	const f = FIELD_BY_ID.get(id);
	if (!f) return id;
	return f.short === f.label ? f.label : `${f.short} ${f.label}`;
}

/** Values that never count as a match (similarity, "exists", neighbour coverage). */
export const NULL_VALUES = new Set(["", "none", "not reported", "not applicable", "n/a"]);

export function isInformative(v: string): boolean {
	return !NULL_VALUES.has(v.trim().toLowerCase());
}

/** D9 level codes in schema order. "D2" must be tested before "D". */
export const D9_CODES = ["A", "B", "C", "D", "D2", "E"];
const D9_RE = /^(D2|A|B|C|D|E)\s/;

export function d9Code(value: string): string | null {
	const m = D9_RE.exec(value.trim());
	return m ? m[1] : null;
}

export const D9_LABELS: Record<string, string> = {
	A: "A Encoder",
	B: "B Repräsentation",
	C: "C Wahrnehmung",
	D: "D Vorhersage",
	D2: "D2 Planungsziel",
	E: "E System",
};

export const OTHER = "other";

export function isOtherValue(v: string): boolean {
	return /^other\s*:/i.test(v.trim()) || v.trim().toLowerCase() === OTHER;
}

export const D6_KEYS = ["bits", "granularity", "method", "sparsity", "tokens", "speedup", "other"];
export const D14_KEYS = ["episodes", "seeds", "uncertainty"];

export const DERIVED_LABELS: Record<string, Record<string, string>> = {
	D6_reported: {
		bits: "Bits",
		granularity: "Granularität",
		method: "Methode",
		sparsity: "Sparsity",
		tokens: "Tokens",
		speedup: "Speed-up",
		other: "Sonstiges",
	},
	D14_reported: { episodes: "Episoden", seeds: "Seeds", uncertainty: "Unsicherheit" },
	inclusion: { included: "eingeschlossen", excluded: "ausgeschlossen" },
};
