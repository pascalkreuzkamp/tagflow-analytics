import { Notice } from "obsidian";
import { parseConfigObject } from "../data/config";
import { applySchema } from "../data/fields";
import { Project, parseCriteria, projectBlocks } from "../data/project";
import { schemaDraftPrompt } from "../data/prompts";
import { FacetLevel, SchemaField, parseSchema, schemaToObject } from "../data/schema";
import { mergeSchema, moveField, putField, removeField } from "../data/schemaEdit";
import { Issue, summarizeIssues } from "../data/validate";
import type { Paper } from "../types";
import { ViewContext, button } from "./common";
import { FieldModal } from "./FieldModal";
import { ProfileModal } from "./ProfileModal";
import { checkRecord } from "./promptActions";
import { ConfirmModal } from "./PromptModal";
import type { Tab, UpdateReason } from "./ResearchView";
import { CopyTextModal, PasteModal } from "./TextModal";

const KIND_LABELS: Record<Issue["kind"], string> = {
	parse: "block not readable",
	project: "other project",
	version: "older schema version",
	unknown: "fields not in schema",
	missing: "fields missing",
	type: "wrong type",
	value: "values not in schema",
	key: "unknown keys",
	evidence: "evidence missing",
	exclusion: "exclusion without valid criterion",
};

const TYPE_LABELS: Record<SchemaField["type"], string> = { single: "single", multi: "multi", text: "text", number: "number", object: "object" };
const FACET_LABELS: Record<string, string> = { true: "top", more: "more", false: "–" };

/** Is a value informative for a field (not empty, not a no-information value)? */
function filled(f: SchemaField, p: Paper): boolean {
	const ok = (v: string | undefined) => !!v && !f.nulls.includes(v);
	if (f.type === "object") return Object.values(p.objects[f.id] ?? {}).some(ok);
	if (f.type === "text" || f.type === "number") return ok(p.text[f.id]);
	return (p.raw[f.id] ?? []).some(ok);
}

/**
 * Centre tab "Schema": fields of the project with their settings and fill
 * rate, the field editor, criteria and gaps as YAML, weights, the prompts for
 * a schema draft, and the check of all extraction blocks.
 */
export class SchemaTab implements Tab {
	private el!: HTMLElement;

	constructor(private ctx: ViewContext) {}

	mount(el: HTMLElement) {
		this.el = el;
	}

	destroy() {}

	update(reason: UpdateReason) {
		if (reason === "data" || reason === "show") this.render();
	}

	private project(): Project | null {
		return this.ctx.data().project;
	}

	private async saveSchema(project: Project, schema: Project["schema"]) {
		await this.ctx.plugin.data.saveProject({ ...project, schema }, ["fields"]);
		new Notice(`Schema saved (version ${schema.version})`);
	}

	private render() {
		const el = this.el;
		el.empty();
		const project = this.project();
		if (!project) {
			el.createDiv({ cls: "tf-empty", text: "The schema editor needs a project note (Settings → Project note)." });
			return;
		}
		const state = this.ctx.data();
		const issues = new Map<string, Issue[]>();
		for (const [key, n] of state.notes) {
			const r = n.extraction?.record;
			if (r && r.schemaVersion !== null) issues.set(key, checkRecord(project, r));
		}

		const head = el.createDiv({ cls: "tf-schema-head" });
		head.createEl("h4", { text: `Schema · version ${project.schema.version} · ${project.schema.fields.length} fields` });
		const bar = head.createDiv({ cls: "tf-toolbar" });
		button(bar, "+ Field", () => this.editField(project, null));
		button(bar, "Criteria", () => this.editCriteria(project));
		button(bar, "Gaps", () => this.editGaps(project));
		button(bar, "Planned paper", () => {
			new ProfileModal(this.ctx.app, state, async (planned) => {
				await this.ctx.plugin.data.saveConfig({ ...state.config, planned_paper: planned });
			}).open();
		});
		button(bar, "Prompt: schema draft", () => {
			const yaml = this.ctx.plugin.data.yaml.stringify(schemaToObject(project.schema));
			new CopyTextModal(
				this.ctx.app,
				"Prompt: schema draft",
				schemaDraftPrompt(project, yaml),
				"Description and research questions come from the project note (frontmatter description). Apply the answer with \"Paste schema\"."
			).open();
		});
		button(bar, "Paste schema", () => this.pasteSchema(project));

		this.renderFields(el, project, issues);
		this.renderChecks(el, issues);
		this.renderWeights(el, project);
	}

	private renderFields(el: HTMLElement, project: Project, issues: Map<string, Issue[]>) {
		const papers = this.ctx.data().corpus.papers.filter((p) => p.included);
		const outside = new Map<string, number>();
		for (const list of issues.values()) for (const i of list) if (i.kind === "value" && i.field) outside.set(i.field, (outside.get(i.field) ?? 0) + 1);

		const table = el.createEl("table", { cls: "tf-schema-table" });
		const hr = table.createEl("thead").createEl("tr");
		for (const h of ["", "Field", "Type", "Values", "Filter", "Matrix", "Evidence", "Prompt", "filled", "not in schema", "since", ""]) hr.createEl("th", { text: h });
		const body = table.createEl("tbody");
		const fields = project.schema.fields;
		fields.forEach((f, i) => {
			const tr = body.createEl("tr");
			const move = tr.createEl("td", { cls: "tf-nowrap" });
			const up = move.createEl("button", { cls: "tf-btn", text: "↑" });
			up.disabled = i === 0;
			up.addEventListener("click", () => void this.saveSchema(project, moveField(project.schema, f.id, -1)));
			const down = move.createEl("button", { cls: "tf-btn", text: "↓" });
			down.disabled = i === fields.length - 1;
			down.addEventListener("click", () => void this.saveSchema(project, moveField(project.schema, f.id, 1)));
			const name = tr.createEl("td");
			name.createEl("strong", { text: f.short });
			name.createSpan({ cls: "tf-muted", text: ` ${f.label}` });
			if (f.prompt) name.setAttr("title", f.prompt);
			tr.createEl("td", { text: TYPE_LABELS[f.type] + (f.role ? ` (${f.role})` : "") });
			tr.createEl("td", { text: f.type === "object" ? `${f.keys.length} keys` : f.values.length ? String(f.values.length) : "frei" });

			const facet = tr.createEl("td").createEl("select", { cls: "dropdown" });
			for (const v of ["true", "more", "false"]) facet.createEl("option", { value: v, text: FACET_LABELS[v] }).selected = String(f.facet) === v;
			facet.addEventListener("change", () => {
				const level: FacetLevel = facet.value === "more" ? "more" : facet.value === "true";
				void this.saveSchema(project, putField(project.schema, f.id, { ...f, facet: level }, false));
			});
			for (const key of ["matrix", "evidence", "ask"] as const) {
				const cb = tr.createEl("td").createEl("input", { type: "checkbox" });
				cb.checked = f[key];
				cb.addEventListener("change", () => void this.saveSchema(project, putField(project.schema, f.id, { ...f, [key]: cb.checked }, false)));
			}
			const n = papers.filter((p) => filled(f, p)).length;
			tr.createEl("td", { cls: "tf-num", text: papers.length ? `${Math.round((n / papers.length) * 100)} %` : "–" }).setAttr("title", `${n} of ${papers.length} included papers`);
			const out = outside.get(f.id) ?? 0;
			const oc = tr.createEl("td", { cls: "tf-num", text: out ? String(out) : "" });
			if (out) oc.addClass("tf-warn");
			tr.createEl("td", { cls: "tf-num", text: String(f.since) });
			const act = tr.createEl("td", { cls: "tf-nowrap" });
			button(act, "Edit", () => this.editField(project, f));
			button(act, "×", () => {
				new ConfirmModal(this.ctx.app, `Delete field ${f.short} from the schema? The values stay in the notes but are no longer analysed.`, async () => {
					await this.saveSchema(project, removeField(project.schema, f.id));
				}).open();
			});
		});
	}

	private usage(fieldId: string, value: string): number {
		return this.ctx.data().corpus.papers.filter((p) => (p.raw[fieldId] ?? []).includes(value)).length;
	}

	private editField(project: Project, f: SchemaField | null) {
		new FieldModal(this.ctx.app, project.schema, f, (id, v) => this.usage(id, v), (schema) => this.saveSchema(project, schema)).open();
	}

	private editCriteria(project: Project) {
		const yaml = this.ctx.plugin.data.yaml;
		new PasteModal(
			this.ctx.app,
			"Inclusion and exclusion criteria",
			"YAML with include (list or map), exclude (map code → text) and rules (map code → text). The criteria go into the screening and extraction prompts.",
			async (text) => {
				let raw: unknown;
				try {
					raw = yaml.parse(text);
				} catch (e) {
					return [`YAML: ${e instanceof Error ? e.message : String(e)}`];
				}
				await this.ctx.plugin.data.saveProject({ ...project, criteria: parseCriteria(raw) }, ["criteria"]);
				new Notice("Criteria saved");
				return [];
			},
			yaml.stringify(projectBlocks(project).criteria)
		).open();
	}

	private editGaps(project: Project) {
		const yaml = this.ctx.plugin.data.yaml;
		const config = this.ctx.data().config;
		new PasteModal(
			this.ctx.app,
			"Gaps",
			"List of gap cards with query, context_query, thresholds and papers. Queries are checked before saving.",
			async (text) => {
				let raw: unknown;
				try {
					raw = yaml.parse(text);
				} catch (e) {
					return [`YAML: ${e instanceof Error ? e.message : String(e)}`];
				}
				applySchema(project.schema);
				const { config: next, errors } = parseConfigObject({
					groups: config.groups,
					gaps: raw,
					planned_paper: config.planned_paper,
					presets: config.presets,
					matrix_presets: config.matrix_presets,
					similarity: config.similarity,
				});
				if (errors.length) return errors;
				await this.ctx.plugin.data.saveConfig({ ...config, gaps: next.gaps });
				new Notice("Gaps saved");
				return [];
			},
			yaml.stringify(config.gaps)
		).open();
	}

	private pasteSchema(project: Project) {
		const yaml = this.ctx.plugin.data.yaml;
		new PasteModal(
			this.ctx.app,
			"Paste schema",
			"Paste the answer to the schema prompt. New fields are added, fields with the same ID take the new definition; no field is deleted.",
			async (text) => {
				const m = /```(?:ya?ml)?[^\n]*\n([\s\S]*?)```/.exec(text);
				let raw: unknown;
				try {
					raw = yaml.parse(m ? m[1] : text);
				} catch (e) {
					return [`YAML: ${e instanceof Error ? e.message : String(e)}`];
				}
				const { schema: draft, errors } = parseSchema(raw, project.schema.version);
				if (errors.length) return errors;
				if (!draft.fields.length) return ["No fields found."];
				const { schema, added, changed } = mergeSchema(project.schema, draft);
				if (!added.length && !changed.length) return ["Nothing changed."];
				await this.saveSchema(project, schema);
				new Notice(`Schema: ${added.length} new, ${changed.length} changed`);
				return [];
			}
		).open();
	}

	private renderChecks(el: HTMLElement, issues: Map<string, Issue[]>) {
		const sec = el.createDiv({ cls: "tf-section" });
		sec.createEl("h5", { text: "Extraction checks" });
		const summary = summarizeIssues(issues);
		if (!summary.length) {
			sec.createDiv({ cls: "tf-muted", text: `All ${issues.size} extraction blocks match the schema.` });
			return;
		}
		sec.createDiv({ cls: "tf-muted tf-small", text: `${issues.size} extraction blocks checked. "Show papers" sets the selection; details are shown per paper.` });
		const table = sec.createEl("table", { cls: "tf-schema-table" });
		for (const s of summary) {
			const tr = table.createEl("tr");
			const label = `${KIND_LABELS[s.kind]}${s.level === "error" ? " (error)" : ""}`;
			tr.createEl("td", { text: label, cls: s.level === "error" ? "tf-warn" : "" });
			tr.createEl("td", { cls: "tf-num", text: `${s.count}×` });
			tr.createEl("td", { cls: "tf-num", text: `${s.keys.length} papers` });
			button(tr.createEl("td"), "Show papers", () => {
				this.ctx.store.setScope({ label: `Check: ${label}`, keys: s.keys });
				new Notice(`${s.keys.length} papers selected`);
			});
		}
	}

	private renderWeights(el: HTMLElement, project: Project) {
		const state = this.ctx.data();
		const sec = el.createDiv({ cls: "tf-section" });
		sec.createEl("h5", { text: "Similarity weights" });
		sec.createDiv({ cls: "tf-muted tf-small", text: "For neighbours, clusters and the graph. Empty or 0 = field does not count; without entries all matrix fields count with 1." });
		const weights = { ...state.config.similarity.weights };
		const grid = sec.createDiv({ cls: "tf-weights" });
		const fields = [{ short: "topic", label: "Topic" }, ...project.schema.fields.filter((f) => f.matrix && (f.type === "single" || f.type === "multi")).map((f) => ({ short: f.short, label: f.label }))];
		for (const f of fields) {
			const row = grid.createDiv({ cls: "tf-weight" });
			row.createSpan({ text: f.short === "topic" ? f.label : `${f.short} ${f.label}` });
			const inp = row.createEl("input", { type: "number" });
			inp.min = "0";
			inp.step = "0.5";
			inp.value = weights[f.short] !== undefined ? String(weights[f.short]) : "";
			inp.addEventListener("change", () => {
				const n = Number(inp.value);
				if (inp.value.trim() && Number.isFinite(n) && n > 0) weights[f.short] = n;
				else delete weights[f.short];
			});
		}
		button(sec, "Save weights", async () => {
			await this.ctx.plugin.data.saveConfig({ ...state.config, similarity: { weights } });
			new Notice("Weights saved");
		});
	}
}
