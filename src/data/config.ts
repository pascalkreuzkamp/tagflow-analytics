import type {
	FacetState,
	FilterPreset,
	GapDef,
	GroupDef,
	MatrixPreset,
	PlannedPaper,
	TagflowConfig,
} from "../types";
import { FIELD_BY_ID, resolveField } from "./fields";
import { validateQuery } from "./query";

export const CONFIG_VERSION = 1;

const VISUAL_SHIFTS = [
	"color / texture",
	"lighting",
	"background / distractor",
	"camera / viewpoint",
	"image corruption (blur, noise, occlusion, weather)",
];

/** Groups exactly as defined in the Mapping Review (sections 3.2–3.4). */
export const DEFAULT_GROUPS: Record<string, GroupDef> = {
	frozen_encoder: { label: "Frozen Encoder", field: "D1", eq: "frozen-encoder latent WM" },
	compression: {
		label: "Kompression",
		field: "D4",
		in: ["PTQ", "QAT", "pruning", "distillation", "token reduction", "latent-dimension reduction"],
	},
	weight_compression: { label: "Gewichtskompression", field: "D4", in: ["PTQ", "QAT", "pruning"] },
	shift_tested: { label: "Verschiebung getestet", field: "D7", exists: true },
	visual_shift: { label: "Visuelle Verschiebung", field: "D7", in: VISUAL_SHIFTS },
	edge_hw: { label: "Edge-Hardware", field: "D8a", in: ["Jetson / edge GPU", "other embedded"] },
	real_robot: { label: "Realer Roboter", field: "D8b", eq: "real robot" },
	level_A: { label: "Ebene A", field: "D9", eq: "A" },
	level_D2: { label: "Ebene D2", field: "D9", eq: "D2" },
	task_driven: { label: "Task-getrieben", field: "D16", eq: "yes" },
	x1: { label: "Eff × Shift (X1)", field: "X1", eq: "yes" },
	x2: { label: "Proxy (X2)", field: "X2", eq: "yes" },
	code_available: { label: "Code verfügbar", field: "D15", eq: "yes" },
};

const RG_THRESHOLDS = { open: 0, thin: 2 };
const CALIBRATION_TARGET = { field: "D11", in: ["target-domain data", "planner rollouts"] };

/** Research gaps RG1–RG6 and the two further findings of section 3.6. */
export const DEFAULT_GAPS: GapDef[] = [
	{
		id: "RG1-PTQ",
		title: "RG1 Kompression latenter WMs: PTQ",
		question: "Wie viele Arbeiten quantisieren ein latentes WM nach dem Training?",
		query: { field: "D4", eq: "PTQ" },
		context_query: { group: "compression" },
		context_label: "Kompression gesamt",
		thresholds: RG_THRESHOLDS,
		note: "12 PTQ; meist DINO-WM, LeWM und PLDM auf Push-T, Wall, Two-Room. PTQ in-distribution ist voll (5 Arbeiten seit Nov. 2026).",
		matrix: { preset: "d4_x_gaps" },
	},
	{
		id: "RG1-pruning",
		title: "RG1 Kompression latenter WMs: Pruning",
		question: "Prunt eine Arbeit ein latentes WM?",
		query: { field: "D4", eq: "pruning" },
		context_query: { group: "compression" },
		context_label: "Kompression gesamt",
		thresholds: RG_THRESHOLDS,
		note: "1 Pruning-Arbeit (R3ZCFCLF, pixelbasiertes TD-MPC auf einem inversen Pendel). Pruning ViT-basierter WMs offen.",
		matrix: { preset: "d4_x_gaps" },
	},
	{
		id: "RG1-QAT",
		title: "RG1 Kompression latenter WMs: QAT",
		question: "Trainiert eine Arbeit ein latentes WM quantisierungsbewusst?",
		query: { field: "D4", eq: "QAT" },
		context_query: { group: "compression" },
		context_label: "Kompression gesamt",
		thresholds: RG_THRESHOLDS,
		note: "0 QAT.",
		matrix: { preset: "d4_x_gaps" },
	},
	{
		id: "RG2",
		title: "RG2 Kompression × visuelle Verschiebung",
		question: "Prüft eine Arbeit ein gewichtskomprimiertes WM unter visueller Verschiebung?",
		query: { all: [{ group: "weight_compression" }, { group: "visual_shift" }, { group: "x1" }] },
		context_query: { all: [{ group: "compression" }, { group: "x1" }] },
		context_label: "andere Kompression × Shift (X1)",
		thresholds: RG_THRESHOLDS,
		note: "0 / 226; 6 Arbeiten kombinieren andere Kompression mit Shift. Offen, klarster Beitrag.",
		matrix: { preset: "d4_x_d7" },
	},
	{
		id: "RG3",
		title: "RG3 Billiger Vorhersager des Erfolgs komprimierter Modelle",
		question: "Wird ein billiges Maß als Vorhersager des Planungserfolgs komprimierter Modelle unter Verschiebung getestet?",
		query: { all: [{ group: "x2" }, { group: "compression" }, { group: "shift_tested" }] },
		context_query: { all: [{ group: "x2" }, { group: "compression" }] },
		context_label: "Proxy ∧ Kompression (ohne Shift-Bedingung)",
		thresholds: RG_THRESHOLDS,
		note: "ZD8V43VJ (Rangwechsel vs. Marge), FLSVPBBN (Fehlerort), TAY9Q9MQ (VIScore, unkomprimiert). In-distribution weitgehend besetzt; unter Verschiebung offen.",
		papers: ["ZD8V43VJ", "FLSVPBBN", "TAY9Q9MQ"],
		matrix: { preset: "d4_x_gaps" },
	},
	{
		id: "RG4",
		title: "RG4 Kalibrierung auf vom Planer besuchten Zuständen der Einsatzumgebung",
		question: "Kalibriert eine Arbeit die Kompression mit Daten aus der Zielumgebung oder Planer-Rollouts und testet unter Verschiebung?",
		query: { all: [{ group: "compression" }, CALIBRATION_TARGET, { group: "shift_tested" }] },
		context_query: { all: [{ group: "compression" }, CALIBRATION_TARGET] },
		context_label: "Kompression ∧ Zieldaten/Rollouts (ohne Shift)",
		thresholds: RG_THRESHOLDS,
		note: "ZD8V43VJ Module-MSE, KRDETJVJ rollout-aware, FLSVPBBN globale FP-Supervision; Daten aus Training oder Planer-Rollouts. Ziel besetzt; Daten aus der Zielumgebung unter Shift offen.",
		papers: ["ZD8V43VJ", "KRDETJVJ", "FLSVPBBN"],
		matrix: { preset: "d4_x_d11" },
	},
	{
		id: "RG5",
		title: "RG5 Räumliche Information im komprimierten Encoder",
		question: "Misst eine Arbeit auf Encoder-Ebene (A) nach Kompression?",
		query: { all: [{ group: "level_A" }, { group: "compression" }] },
		context_query: { group: "level_A" },
		context_label: "Ebene A gesamt",
		thresholds: RG_THRESHOLDS,
		note: "7 Arbeiten messen auf Ebene A; keine prüft räumliche Information nach Kompression. Die räumliche Information selbst ist kein extrahiertes Merkmal: die Abfrage zählt nur Ebene A ∧ Kompression. Außerhalb des Reviews, indirekt gestützt.",
		matrix: { preset: "d5_x_d9" },
	},
	{
		id: "RG6",
		title: "RG6 Komprimierte Planung auf eingebetteter Hardware",
		question: "Läuft ein gewichtskomprimiertes WM auf eingebetteter Hardware?",
		query: { all: [{ group: "edge_hw" }, { group: "weight_compression" }] },
		context_query: { group: "edge_hw" },
		context_label: "Edge-Hardware gesamt",
		thresholds: RG_THRESHOLDS,
		note: "10 auf eingebetteten Geräten, 3 davon quantisiert (plus 1 Pruning); keine Energie für komprimierte WMs auf realem Gerät; keine Budgetverteilung über Bitbreite, Tokens und Planer.",
		matrix: { preset: "d4_x_d8a" },
	},
	{
		id: "Z1",
		title: "Token-Reduktion und Quantisierung bei gleicher Latenz",
		question: "Vergleicht eine Arbeit Token-Reduktion und Quantisierung bei gleicher Latenz?",
		query: null,
		context_query: { all: [{ field: "D4", eq: "PTQ" }, { field: "D4", eq: "token reduction" }] },
		context_label: "Arbeiten mit PTQ und Token-Reduktion",
		note: "Nie bei gleicher Latenz verglichen (Mapping Review 3.6). Nicht aus den Feldern berechenbar.",
		papers: [],
	},
	{
		id: "Z2",
		title: "Wiederherstellung nach Quantisierung unter Verschiebung",
		question: "Wird die Wiederherstellung nach Quantisierung unter Verschiebung geprüft?",
		query: null,
		note: "Wiederherstellung nach Quantisierung nur in-distribution veröffentlicht (FLSVPBBN). Nicht aus den Feldern berechenbar.",
		papers: ["FLSVPBBN"],
	},
];

const TABLE_32_COLS = [
	"frozen_encoder",
	"compression",
	"shift_tested",
	"edge_hw",
	"real_robot",
	"level_A",
	"level_D2",
	"task_driven",
	"x1",
	"x2",
];

const TABLE_33_ROWS = [
	"QAT",
	"pruning",
	"PTQ",
	"distillation",
	"latent-dimension reduction",
	"token reduction",
	"amortized planning",
	"efficient rollout",
	"small architecture",
	"hardware or system optimization",
	"none",
];

const TABLE_33_COLS = ["shift_tested", "x1", "x2", "task_driven", "edge_hw", "real_robot", "level_A", "level_D2"];

export const DEFAULT_MATRIX_PRESETS: MatrixPreset[] = [
	{
		id: "topic_x_features",
		label: "Thema × Merkmale (Tabelle 3.2)",
		rows: { field: "topic" },
		cols: { field: "group", values: TABLE_32_COLS },
	},
	{
		id: "d4_x_gaps",
		label: "D4-Methode × Lückenmerkmale (Tabelle 3.3)",
		rows: { field: "D4", values: TABLE_33_ROWS },
		cols: { field: "group", values: TABLE_33_COLS },
	},
	{ id: "d4_x_d7", label: "D4 × D7 (Kompression gegen Verschiebung, RG2)", rows: { field: "D4" }, cols: { field: "D7" } },
	{ id: "d4_x_d8a", label: "D4 × D8a (Methode gegen Hardware, RG6)", rows: { field: "D4" }, cols: { field: "D8a" } },
	{ id: "d4_x_d11", label: "D4 × D11 (Methode gegen Kalibrierdaten, RG4)", rows: { field: "D4" }, cols: { field: "D11" } },
	{ id: "d5_x_d9", label: "D5 Modul × D9 Messebene", rows: { field: "D5" }, cols: { field: "D9" } },
	{ id: "d2_x_d4", label: "D2 Encoder × D4", rows: { field: "D2" }, cols: { field: "D4" } },
	{ id: "d12_x_topic", label: "D12-Kategorie × Thema", rows: { field: "D12" }, cols: { field: "topic" } },
];

/** Profile of the planned paper, Mapping Review section 3.7. */
export const DEFAULT_PLANNED: PlannedPaper = {
	label: "Geplantes Paper 1",
	topic: "E1 Kompression und Hardware",
	values: {
		D1: ["frozen-encoder latent WM", "end-to-end latent WM"],
		D2: ["DINOv2", "own ViT"],
		D3: ["CEM / iCEM"],
		D4: ["PTQ"],
		D5: ["encoder", "predictor"],
		D7: ["color / texture", "lighting", "background / distractor"],
		D8a: ["Jetson / edge GPU", "desktop / server GPU"],
		D8b: ["simulation", "real robot"],
		D9: ["A", "B", "D2", "E"],
		D11: ["target-domain data", "planner rollouts"],
		X1: ["yes"],
		X2: ["yes"],
		D16: ["yes"],
	},
};

/** Closest neighbours of the planned paper, Mapping Review table 3.4. */
const CORE_NEIGHBOURS = [
	"TSGKNPA2", "DQ3CMD8R", "ZAQRSVI9", "KRDETJVJ", "4Q8543AM", "4G27LMUU", "GB94ZBP8",
	"ZD8V43VJ", "FLSVPBBN", "UYDRHP9P", "R3ZCFCLF", "HSIHDJEW", "22YKFLYI", "EVNDEFFN",
	"5NA3HNRL", "KMTJPMLD", "6CYZ2NEQ", "WDDVMBAL", "V7IDN694", "VAKBWJ7G", "TAY9Q9MQ",
];

const emptyFilter = () => ({ facets: {}, modes: {}, search: "" });

export const DEFAULT_PRESETS: Record<string, FilterPreset> = {
	weight_compression: {
		label: "Gewichtskompression",
		filter: { ...emptyFilter(), facets: { group: { weight_compression: 1 } } },
	},
	visual_shifts: {
		label: "Visuelle Shifts",
		filter: { ...emptyFilter(), facets: { group: { visual_shift: 1 } } },
	},
	core_neighbours: {
		label: "Kern-Nachbarn (Tabelle 3.4)",
		filter: emptyFilter(),
		scope: { label: "Kern-Nachbarn (Tabelle 3.4)", keys: CORE_NEIGHBOURS },
	},
};

export const DEFAULT_WEIGHTS: Record<string, number> = {
	D1: 1,
	D2: 1,
	D3: 1,
	D4: 2,
	D5: 1,
	D7: 1,
	D9: 1,
	D12: 0.5,
	topic: 1,
};

export function defaultConfig(): TagflowConfig {
	return JSON.parse(
		JSON.stringify({
			version: CONFIG_VERSION,
			groups: DEFAULT_GROUPS,
			gaps: DEFAULT_GAPS,
			planned_paper: DEFAULT_PLANNED,
			presets: DEFAULT_PRESETS,
			matrix_presets: DEFAULT_MATRIX_PRESETS,
			similarity: { weights: DEFAULT_WEIGHTS },
		})
	);
}

export function serializeConfig(c: TagflowConfig): string {
	return JSON.stringify(c, null, 2) + "\n";
}

function isObj(v: unknown): v is Record<string, unknown> {
	return !!v && typeof v === "object" && !Array.isArray(v);
}

function strList(v: unknown): string[] {
	return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function facetStates(v: unknown, where: string, errors: string[]): Record<string, FacetState> {
	const out: Record<string, FacetState> = {};
	if (v === undefined) return out;
	if (!isObj(v)) {
		errors.push(`${where}: facets must be an object`);
		return out;
	}
	for (const [f, states] of Object.entries(v)) {
		const id = resolveField(f);
		if (!id) {
			errors.push(`${where}: unknown field "${f}"`);
			continue;
		}
		if (!isObj(states)) continue;
		const st: FacetState = {};
		for (const [val, s] of Object.entries(states)) if (s === 1 || s === -1) st[val] = s;
		out[id] = st;
	}
	return out;
}

/**
 * Parse and validate tagflow-config.json. Missing sections fall back to the
 * defaults; invalid entries are dropped and reported, never silently changed
 * in the file.
 */
export function parseConfig(text: string): { config: TagflowConfig; errors: string[] } {
	const errors: string[] = [];
	const def = defaultConfig();
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (e) {
		return { config: def, errors: [`invalid JSON: ${e instanceof Error ? e.message : String(e)}`] };
	}
	if (!isObj(raw)) return { config: def, errors: ["config must be a JSON object"] };

	const groups: Record<string, GroupDef> = isObj(raw.groups) ? (raw.groups as Record<string, GroupDef>) : def.groups;
	if (raw.groups !== undefined && !isObj(raw.groups)) errors.push("groups must be an object");
	const validGroups: Record<string, GroupDef> = {};
	for (const [id, g] of Object.entries(groups)) {
		const errs = validateQuery(g, groups);
		if (errs.length) errors.push(`group ${id}: ${errs.join("; ")}`);
		else validGroups[id] = g;
	}

	const gaps: GapDef[] = [];
	const gapList = Array.isArray(raw.gaps) ? raw.gaps : raw.gaps === undefined ? def.gaps : [];
	if (raw.gaps !== undefined && !Array.isArray(raw.gaps)) errors.push("gaps must be a list");
	for (const g of gapList) {
		if (!isObj(g) || typeof g.id !== "string") {
			errors.push("gap without id skipped");
			continue;
		}
		const gap = { ...(g as unknown as GapDef) };
		gap.title = typeof g.title === "string" ? g.title : gap.id;
		for (const k of ["query", "context_query"] as const) {
			const q = gap[k];
			if (q === null || q === undefined) continue;
			const errs = validateQuery(q, validGroups);
			if (errs.length) {
				errors.push(`gap ${gap.id} ${k}: ${errs.join("; ")}`);
				gap[k] = null;
			}
		}
		if (gap.query === undefined) gap.query = null;
		gap.papers = strList(g.papers);
		const t = isObj(g.thresholds) ? g.thresholds : {};
		gap.thresholds = {
			open: Number.isFinite(Number(t.open)) ? Number(t.open) : 0,
			thin: Number.isFinite(Number(t.thin)) ? Number(t.thin) : 2,
		};
		if (gap.matrix && isObj(gap.matrix)) {
			gap.matrix = {
				preset: String(gap.matrix.preset ?? ""),
				filter: facetStates(gap.matrix.filter, `gap ${gap.id} matrix`, errors),
			};
		}
		gaps.push(gap);
	}

	const presetsRaw = isObj(raw.presets) ? raw.presets : raw.presets === undefined ? def.presets : {};
	const presets: Record<string, FilterPreset> = {};
	for (const [id, p] of Object.entries(presetsRaw)) {
		if (!isObj(p)) continue;
		const f = isObj(p.filter) ? p.filter : {};
		presets[id] = {
			label: typeof p.label === "string" ? p.label : id,
			filter: {
				facets: facetStates(f.facets, `preset ${id}`, errors),
				modes: isObj(f.modes) ? (f.modes as Record<string, "any" | "all">) : {},
				search: typeof f.search === "string" ? f.search : "",
			},
		};
		if (isObj(p.scope)) {
			presets[id].scope = { label: String(p.scope.label ?? id), keys: strList(p.scope.keys) };
		}
	}

	const mpRaw = Array.isArray(raw.matrix_presets) ? raw.matrix_presets : raw.matrix_presets === undefined ? def.matrix_presets : [];
	const matrixPresets: MatrixPreset[] = [];
	for (const m of mpRaw) {
		if (!isObj(m) || typeof m.id !== "string" || !isObj(m.rows) || !isObj(m.cols)) {
			errors.push("matrix preset without id, rows or cols skipped");
			continue;
		}
		const r = resolveField(String(m.rows.field));
		const c = resolveField(String(m.cols.field));
		if (!r || !c || !FIELD_BY_ID.get(r)?.matrix || !FIELD_BY_ID.get(c)?.matrix) {
			errors.push(`matrix preset ${m.id}: unknown or unsupported field`);
			continue;
		}
		matrixPresets.push({
			id: m.id,
			label: typeof m.label === "string" ? m.label : m.id,
			rows: { field: r, values: Array.isArray(m.rows.values) ? strList(m.rows.values) : undefined },
			cols: { field: c, values: Array.isArray(m.cols.values) ? strList(m.cols.values) : undefined },
			filter: m.filter ? facetStates(m.filter, `matrix preset ${m.id}`, errors) : undefined,
		});
	}

	let planned = def.planned_paper;
	if (isObj(raw.planned_paper)) {
		const pp = raw.planned_paper;
		const values: Record<string, string[]> = {};
		if (isObj(pp.values)) {
			for (const [f, v] of Object.entries(pp.values)) {
				if (!resolveField(f)) errors.push(`planned_paper: unknown field "${f}"`);
				else values[f] = strList(v);
			}
		}
		planned = {
			label: typeof pp.label === "string" ? pp.label : def.planned_paper.label,
			topic: typeof pp.topic === "string" ? pp.topic : undefined,
			values,
		};
	}

	const weights: Record<string, number> = {};
	const wRaw = isObj(raw.similarity) && isObj(raw.similarity.weights) ? raw.similarity.weights : def.similarity.weights;
	for (const [f, w] of Object.entries(wRaw)) {
		const n = Number(w);
		if (!resolveField(f)) errors.push(`similarity: unknown field "${f}"`);
		else if (Number.isFinite(n) && n > 0) weights[f] = n;
	}

	return {
		config: {
			version: typeof raw.version === "number" ? raw.version : CONFIG_VERSION,
			groups: validGroups,
			gaps,
			planned_paper: planned,
			presets,
			matrix_presets: matrixPresets,
			similarity: { weights },
		},
		errors,
	};
}

/** Group label or id. */
export function groupLabel(config: TagflowConfig, id: string): string {
	return config.groups[id]?.label ?? id;
}

