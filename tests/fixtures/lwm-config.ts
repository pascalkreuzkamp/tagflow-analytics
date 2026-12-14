/**
 * Configuration of the LWM Mapping Review as it was built into TagFlow 2.x.
 * Used once to generate the project note and in tests.
 */
import type { FilterPreset, GapDef, GroupDef, MatrixPreset, PlannedPaper } from "../../src/types";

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


/* ---------- schema of the LWM Mapping Review (labels of TagFlow 2.x) ---------- */

import { inferLegacySchema } from "../../src/data/extraction";
import type { ProjectSchema } from "../../src/data/schema";
import type { TagflowConfig } from "../../src/types";

const LABELS: Record<string, [string, string]> = {
	axes: ["Achsen", "Achsen"],
	D1_model_class: ["D1", "Modellklasse"],
	D2_encoder: ["D2", "Encoder"],
	D2_encoder_size: ["D2b", "Encodergröße"],
	D3_planner: ["D3", "Planer"],
	D4_efficiency_method: ["D4", "Effizienzmethode"],
	D5_module: ["D5", "Modul"],
	D6_strength: ["D6", "Stärke berichtet"],
	D7_shift: ["D7", "Verschiebung"],
	D8_efficiency_hardware: ["D8a", "Hardware (Kosten)"],
	D8_success_setting: ["D8b", "Setting (Erfolg)"],
	D9_measurement_levels: ["D9", "Messebene"],
	D10_metrics: ["D10", "Metriken"],
	D11_calibration_data: ["D11", "Kalibrierdaten"],
	D12_environment_categories: ["D12", "Umgebungskategorie"],
	D12_environments: ["D12e", "Umgebungen"],
	D12_environment_categories_note: ["D12n", "Hinweis zu D12"],
	D13_research_type: ["D13", "Forschungstyp"],
	D14_statistics: ["D14", "Statistik berichtet"],
	D15_code: ["D15", "Code"],
	D16_task_drives_compression: ["D16", "Task-getrieben"],
	X_efficiency_x_robustness: ["X1", "Effizienz × Shift"],
	X_compression_vs_success_proxy: ["X2", "Proxy für Erfolg"],
	review_status: ["Status", "Review-Status"],
	source: ["Quelle", "Quelle"],
	title: ["Titel", "Titel"],
	venue: ["Venue", "Venue"],
	key_finding: ["Kernaussage", "Kernaussage"],
	schema_gaps: ["Schemalücken", "Schemalücken"],
};

const ORDER = [
	"title", "venue", "review_status", "axes", "D1_model_class", "D2_encoder", "D2_encoder_size", "D3_planner",
	"D4_efficiency_method", "D5_module", "D6_strength", "D7_shift", "D8_efficiency_hardware", "D8_success_setting",
	"D9_measurement_levels", "D10_metrics", "D11_calibration_data", "D12_environment_categories", "D12_environments",
	"D12_environment_categories_note", "D13_research_type", "D14_statistics", "D15_code", "D16_task_drives_compression",
	"X_efficiency_x_robustness", "X_compression_vs_success_proxy", "source", "key_finding", "schema_gaps",
];

export function lwmSchema(json: unknown): ProjectSchema {
	const s = inferLegacySchema(json);
	for (const f of s.fields) {
		const l = LABELS[f.id];
		if (l) [f.short, f.label] = l;
	}
	const get = (id: string) => {
		const f = s.fields.find((x) => x.id === id);
		if (!f) throw new Error(id);
		return f;
	};
	get("D9_measurement_levels").codes = [
		{ code: "A", label: "A Encoder" },
		{ code: "B", label: "B Repräsentation" },
		{ code: "C", label: "C Wahrnehmung" },
		{ code: "D", label: "D Vorhersage" },
		{ code: "D2", label: "D2 Planungsziel" },
		{ code: "E", label: "E System" },
	];
	get("D6_strength").keys = [
		["bits", "Bits"], ["granularity", "Granularität"], ["method", "Methode"], ["sparsity", "Sparsity"],
		["tokens", "Tokens"], ["speedup", "Speed-up"], ["other", "Sonstiges"],
	].map(([key, label]) => ({ key, label }));
	get("D14_statistics").keys = [["episodes", "Episoden"], ["seeds", "Seeds"], ["uncertainty", "Unsicherheit"]].map(([key, label]) => ({ key, label }));
	for (const id of ["D10_metrics", "D12_environments"]) Object.assign(get(id), { facet: false, matrix: false });
	for (const id of ["title", "venue", "key_finding", "schema_gaps", "D12_environment_categories_note", "source"]) get(id).evidence = false;
	Object.assign(get("source"), { facet: true, matrix: true });
	Object.assign(get("review_status"), { evidence: false });
	s.fields.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
	return s;
}

export function lwmConfig(): TagflowConfig {
	return JSON.parse(
		JSON.stringify({
			version: 1,
			groups: DEFAULT_GROUPS,
			gaps: DEFAULT_GAPS,
			planned_paper: DEFAULT_PLANNED,
			presets: DEFAULT_PRESETS,
			matrix_presets: DEFAULT_MATRIX_PRESETS,
			similarity: { weights: DEFAULT_WEIGHTS },
		})
	);
}
