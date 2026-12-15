/**
 * Prompts generated from the project schema: screening, extraction,
 * supplement (fields added or changed later) and a draft of a schema. The
 * plugin never calls a model; the user copies the prompt into their LLM and
 * pastes the YAML answer back. Pure module.
 */
import type { Project } from "./project";
import type { SchemaField } from "./schema";

/** What the prompt says about the paper; the full text is attached by the user. */
export interface PaperInfo {
	key: string;
	title: string;
	creators: string[];
	year: number | null;
	doi: string;
}

const TYPE_TEXT: Record<SchemaField["type"], string> = {
	single: "exactly one value",
	multi: "a list of all values that apply",
	text: "free text, short",
	number: "a number",
	object: "an object with the keys listed below",
};

function paperBlock(p: PaperInfo): string {
	const lines = [`- Zotero key: ${p.key}`, `- Title: ${p.title || "(unknown)"}`];
	if (p.creators.length) lines.push(`- Authors: ${p.creators.join("; ")}`);
	if (p.year) lines.push(`- Year: ${p.year}`);
	if (p.doi) lines.push(`- DOI: ${p.doi}`);
	return lines.join("\n");
}

function intro(project: Project): string {
	const lines = [`You are coding papers for the systematic review "${project.name}".`];
	if (project.description) lines.push("", project.description);
	return lines.join("\n");
}

/** Inclusion and exclusion criteria plus decision rules, or "" if the project has none. */
export function criteriaText(project: Project): string {
	const c = project.criteria;
	if (!c.include.length && !c.exclude.length) return "";
	const out: string[] = [];
	if (c.include.length) out.push("Inclusion criteria (all must hold):", ...c.include.map((t, i) => `- ${/^[A-Z]+\d+\s*[:.]/.test(t) ? t : `IC${i + 1}: ${t}`}`));
	if (c.exclude.length) out.push("", "Exclusion criteria (none may hold):", ...c.exclude.map((e) => `- ${e.id}: ${e.text}`));
	if (c.rules.length) out.push("", "Decision rules for borderline cases:", ...c.rules.map((r) => `- ${r.id}: ${r.text}`));
	return out.join("\n");
}

function q(v: string): string {
	return "`" + v + "`";
}

/** Description of one field for the model. */
export function fieldText(f: SchemaField): string {
	const name = f.short && f.short !== f.id ? `${f.id} (${f.short}, ${f.label})` : `${f.id} (${f.label})`;
	const lines = [`### ${name}`];
	if (f.prompt) lines.push(`Question: ${f.prompt}`);
	lines.push(`Answer: ${TYPE_TEXT[f.type]}.`);
	if (f.type === "object") {
		for (const k of f.keys) lines.push(`- ${q(k.key)}${k.label && k.label !== k.key ? `: ${k.label}` : ""}`);
		lines.push(`Use ${f.nulls.map(q).join(" or ")} for keys the paper does not report.`);
	} else if (f.values.length) {
		lines.push("Allowed values:");
		for (const v of f.values) lines.push(`- ${q(v)}${f.descriptions[v] ? ` — ${f.descriptions[v]}` : ""}`);
		lines.push(`If no value fits, write ${q("other: <short description>")}.`);
	}
	if (f.type !== "object" && f.nulls.length) lines.push(`No information: ${f.nulls.map(q).join(", ")}.`);
	if (f.evidence) lines.push("Evidence required.");
	return lines.join("\n");
}

function templateLine(f: SchemaField): string[] {
	switch (f.type) {
		case "multi":
			return [`${f.id}: []`];
		case "number":
			return [`${f.id}: null`];
		case "object":
			return [`${f.id}:`, ...(f.keys.length ? f.keys.map((k) => `  ${k.key}: ""`) : ["  key: \"\""])];
		default:
			return [`${f.id}: ""`];
	}
}

/** YAML skeleton of the answer: reserved keys, the fields in schema order, evidence. */
export function outputTemplate(project: Project, fields: SchemaField[], today: string, withScreening = true): string {
	const lines = [`project: ${project.name}`, `schema_version: ${project.schema.version}`, `extracted: ${today}`];
	if (withScreening) lines.push("included: true", "exclusion_criterion: null");
	for (const f of fields) lines.push(...templateLine(f));
	const ev = fields.filter((f) => f.evidence);
	if (ev.length) lines.push("evidence:", ...ev.map((f) => `  ${f.id}: ""`));
	return lines.join("\n");
}

const RULES = [
	"Use only the allowed values, spelled exactly as given (case, spaces, slashes).",
	"Do not guess. If the paper does not report something, use the field's no-information value.",
	"Evidence: for every field marked \"Evidence required\" whose value is not a no-information value, add an entry under `evidence:` with the location and a verbatim quote of at most 25 words, e.g. `Page 4: '…'`. Leave the entry out if there is no value.",
	"Answer with exactly one fenced YAML code block (```yaml … ```) and nothing else. Keep the keys and their order from the template.",
];

/** Fields the extraction prompt asks for, in schema order. */
export function askedFields(project: Project): SchemaField[] {
	return project.schema.fields.filter((f) => f.ask);
}

export function extractionPrompt(project: Project, paper: PaperInfo, today: string): string {
	const fields = askedFields(project);
	const criteria = criteriaText(project);
	const parts = [
		intro(project),
		"Code the attached paper. Read the full text, including tables and appendix.",
		"## Paper\n" + paperBlock(paper),
	];
	if (criteria) {
		parts.push(
			"## Eligibility\n" +
				criteria +
				"\n\nSet `included: false` and `exclusion_criterion` to the code of the first criterion that fails if the paper is not eligible; then fill only the fields you can answer quickly."
		);
	}
	parts.push("## Fields\n\n" + fields.map(fieldText).join("\n\n"));
	parts.push("## Rules\n" + RULES.map((r) => `- ${r}`).join("\n"));
	parts.push("## Answer template\n```yaml\n" + outputTemplate(project, fields, today, !!criteria) + "\n```");
	return parts.join("\n\n") + "\n";
}

/**
 * Prompt for fields that were added or changed after the paper was coded.
 * `current` shows the model what was coded so far for these fields.
 */
export function supplementPrompt(project: Project, paper: PaperInfo, fieldIds: string[], today: string, current: Record<string, unknown> = {}): string {
	const fields = project.schema.fields.filter((f) => fieldIds.includes(f.id));
	const parts = [
		intro(project),
		`This paper was coded before. Code only the fields below (schema version ${project.schema.version}); leave everything else out of the answer.`,
		"## Paper\n" + paperBlock(paper),
		"## Fields\n\n" + fields.map(fieldText).join("\n\n"),
	];
	const known = fields.filter((f) => current[f.id] !== undefined);
	if (known.length) {
		parts.push(
			"## Coded so far (check and correct)\n" +
				known.map((f) => `- ${f.id}: ${JSON.stringify(current[f.id])}`).join("\n")
		);
	}
	parts.push("## Rules\n" + RULES.map((r) => `- ${r}`).join("\n"));
	parts.push("## Answer template\n```yaml\n" + outputTemplate(project, fields, today, false) + "\n```");
	return parts.join("\n\n") + "\n";
}

export function screeningPrompt(project: Project, paper: PaperInfo): string {
	const criteria = criteriaText(project);
	const parts = [
		intro(project),
		"Decide whether the attached paper is eligible. Use the full text if it is attached, otherwise title and abstract.",
		"## Paper\n" + paperBlock(paper),
		"## Criteria\n" + (criteria || "(The project has no criteria yet.)"),
		"## Rules\n" +
			[
				"Apply the criteria literally; use the decision rules for borderline cases.",
				"If you cannot decide from the material, set `included: null`.",
				"Answer with exactly one fenced YAML code block and nothing else.",
			]
				.map((r) => `- ${r}`)
				.join("\n"),
		"## Answer template\n```yaml\nkey: " +
			paper.key +
			"\nincluded: true\nexclusion_criterion: null\nreason: \"\"\nevidence: \"\"\n```\n`exclusion_criterion`: code of the first criterion that fails. `reason`: one sentence. `evidence`: location and a verbatim quote of at most 25 words.",
	];
	return parts.join("\n\n") + "\n";
}

/** Draft of a coding scheme; `currentYaml` is the existing fields block, if any, to refine. */
export function schemaDraftPrompt(project: Project, currentYaml: string): string {
	const criteria = criteriaText(project);
	const parts = [
		`You help design the coding scheme (data extraction form) of the systematic review "${project.name}".`,
		project.description ? "## Scope and research questions\n" + project.description : "## Scope and research questions\n(Fill in before sending.)",
	];
	if (criteria) parts.push("## Eligibility\n" + criteria);
	if (currentYaml.trim()) parts.push("## Current scheme (refine it, keep field ids that still fit)\n```yaml\n" + currentYaml.trim() + "\n```");
	parts.push(
		"## Requirements\n" +
			[
				"Every field answers part of a research question; name the question in `prompt`.",
				"Prefer categorical fields (`single` or `multi`) with 3–12 values over free text. Values of a `single` field are mutually exclusive.",
				"Give each value a one-line description that tells a coder when to choose it.",
				"Use `object` only for a few measured quantities (keys with labels).",
				"Field ids: letters, digits and underscores, stable, e.g. `D4_efficiency_method`. `short` is a code of at most 4 characters.",
				"8–20 fields in total.",
			]
				.map((r) => `- ${r}`)
				.join("\n")
	);
	parts.push(
		"## Format\nAnswer with exactly one fenced YAML code block, a map from field id to its definition:\n```yaml\nD1_model_class:\n  short: D1\n  label: Model class\n  type: multi            # single | multi | text | number | object\n  prompt: Which kind of world model is used?\n  values:\n    frozen-encoder latent WM: pretrained encoder kept fixed\n    end-to-end latent WM: encoder trained with the dynamics\n  null: [none, not reported, not applicable]\n  evidence: true\nD6_strength:\n  short: D6\n  label: Compression strength\n  type: object\n  keys:\n    bits: bit width\n    speedup: measured speed-up\n```"
	);
	return parts.join("\n\n") + "\n";
}
