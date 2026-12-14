import type { App } from "obsidian";
import type { ExtractionRecord } from "../data/extraction";
import type { Project, Yaml } from "../data/project";
import type { ProjectSchema, SchemaField } from "../data/schema";
import { mergeRecord, parsePastedExtraction } from "../data/validate";
import { checkRecord, renderIssues } from "./promptActions";
import { PasteModal } from "./TextModal";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : []);

/**
 * Form for one extraction block, generated from the schema. Calls `onSave`
 * with the edited record; fields the schema does not know are kept as they are.
 */
export class ExtractionEditor {
	private draft: ExtractionRecord;
	private schema: ProjectSchema;

	constructor(
		private root: HTMLElement,
		private env: { app: App; yaml: Yaml; project: Project },
		base: ExtractionRecord,
		private onSave: (r: ExtractionRecord) => Promise<void>,
		private onCancel: () => void
	) {
		this.schema = env.project.schema;
		this.draft = JSON.parse(JSON.stringify(base)) as ExtractionRecord;
	}

	/** Paste an LLM answer: its fields replace those of the draft. */
	paste() {
		new PasteModal(
			this.env.app,
			"YAML einfügen",
			"Antwort des LLM einfügen (der ```yaml-Block reicht). Felder aus der Antwort ersetzen die im Formular; gespeichert wird erst mit „In Zotero speichern“.",
			(text) => {
				const { record, errors, full } = parsePastedExtraction(text, this.env.yaml);
				if (!record) return errors;
				if (record.project && record.project !== this.env.project.name) return [`Die Antwort gehört zu Projekt „${record.project}“.`];
				this.draft = mergeRecord(this.draft, record, full);
				this.render();
				return [];
			}
		).open();
	}

	render() {
		const root = this.root;
		root.empty();
		root.addClass("tf-editor");
		const d = this.draft;
		const top = root.createDiv({ cls: "tf-ed-bar" });
		top.createEl("button", { text: "YAML einfügen" }).addEventListener("click", () => this.paste());
		renderIssues(root, checkRecord(this.env.project, this.result()), true);
		const inc = root.createDiv({ cls: "tf-ed-row" });
		const cb = inc.createEl("input", { type: "checkbox" });
		cb.checked = d.included;
		cb.addEventListener("change", () => (d.included = cb.checked));
		inc.createSpan({ text: " eingeschlossen" });
		const excl = inc.createEl("input", { type: "text", cls: "tf-ed-text", placeholder: "Ausschlussgrund" });
		excl.value = d.exclusionCriterion ?? "";
		excl.addEventListener("input", () => (d.exclusionCriterion = excl.value.trim() || null));

		for (const f of this.schema.fields) this.field(root.createDiv({ cls: "tf-ed-field" }), f);

		const bar = root.createDiv({ cls: "tf-ed-bar" });
		const status = bar.createSpan({ cls: "tf-muted tf-small" });
		const save = bar.createEl("button", { cls: "mod-cta", text: "In Zotero speichern" });
		const cancel = bar.createEl("button", { text: "Abbrechen" });
		cancel.addEventListener("click", () => this.onCancel());
		save.addEventListener("click", async () => {
			save.disabled = true;
			status.setText("Speichern …");
			try {
				await this.onSave(this.result());
			} catch (e) {
				status.setText(e instanceof Error ? e.message : String(e));
				save.disabled = false;
			}
		});
	}

	/** The edited record; empty values are removed. */
	result(): ExtractionRecord {
		const d = JSON.parse(JSON.stringify(this.draft)) as ExtractionRecord;
		for (const [k, v] of Object.entries(d.values)) {
			if (v === "" || v === null || (Array.isArray(v) && v.length === 0) || (isObj(v) && Object.keys(v).length === 0)) delete d.values[k];
		}
		for (const [k, v] of Object.entries(d.evidence)) if (!v.trim()) delete d.evidence[k];
		if (d.schemaVersion === null) d.schemaVersion = this.schema.version;
		return d;
	}

	private field(box: HTMLElement, f: SchemaField) {
		const d = this.draft;
		const head = box.createDiv({ cls: "tf-ed-label" });
		head.createSpan({ text: f.short === f.label ? f.label : `${f.short} ${f.label}` });
		if (f.prompt) head.setAttr("title", f.prompt);
		const cur = d.values[f.id];
		if (f.type === "text" || f.type === "number") {
			const ta = box.createEl("textarea", { cls: "tf-ed-textarea" });
			ta.rows = f.role === "title" || f.type === "number" ? 1 : 2;
			ta.value = str(cur);
			ta.addEventListener("input", () => (d.values[f.id] = f.type === "number" && ta.value.trim() !== "" && Number.isFinite(Number(ta.value)) ? Number(ta.value) : ta.value.trim()));
		} else if (f.type === "object") {
			const obj: Obj = isObj(cur) ? { ...cur } : {};
			d.values[f.id] = obj;
			const keys = [...f.keys.map((k) => k.key), ...Object.keys(obj).filter((k) => !f.keys.some((x) => x.key === k))];
			for (const k of keys) {
				const row = box.createDiv({ cls: "tf-ed-kv" });
				row.createSpan({ cls: "tf-muted", text: f.keys.find((x) => x.key === k)?.label ?? k });
				const inp = row.createEl("input", { type: "text", cls: "tf-ed-text" });
				inp.value = str(obj[k]);
				inp.addEventListener("input", () => {
					if (inp.value.trim()) obj[k] = inp.value.trim();
					else delete obj[k];
				});
			}
		} else if (f.type === "single") {
			const sel = box.createEl("select", { cls: "dropdown" });
			const value = str(cur);
			const options = [...new Set(["", ...f.values, ...f.nulls, ...(value ? [value] : [])])];
			for (const o of options) sel.createEl("option", { value: o, text: o || "–" }).selected = o === value;
			sel.addEventListener("change", () => (d.values[f.id] = sel.value));
		} else {
			const chosen = new Set(list(cur));
			const known = [...f.values, ...f.nulls.filter((n) => !f.values.includes(n))];
			const chips = box.createDiv({ cls: "tf-ed-chips" });
			const commit = () => (d.values[f.id] = [...known.filter((v) => chosen.has(v)), ...[...chosen].filter((v) => !known.includes(v))]);
			for (const v of known) {
				const chip = chips.createSpan({ cls: "tf-chip tf-ed-chip", text: v });
				chip.toggleClass("is-on", chosen.has(v));
				if (f.descriptions[v]) chip.setAttr("title", f.descriptions[v]);
				chip.addEventListener("click", () => {
					if (chosen.has(v)) chosen.delete(v);
					else chosen.add(v);
					chip.toggleClass("is-on", chosen.has(v));
					commit();
				});
			}
			const extra = box.createEl("input", { type: "text", cls: "tf-ed-text", placeholder: "weitere Werte, mit ; getrennt (z. B. other: …)" });
			extra.value = [...chosen].filter((v) => !known.includes(v)).join("; ");
			extra.addEventListener("input", () => {
				for (const v of [...chosen]) if (!known.includes(v)) chosen.delete(v);
				for (const v of extra.value.split(";").map((x) => x.trim()).filter(Boolean)) chosen.add(v);
				commit();
			});
		}
		if (f.evidence) {
			const ev = box.createEl("textarea", { cls: "tf-ed-textarea tf-ed-evidence", placeholder: "Beleg (Zitat mit Stelle)" });
			ev.rows = 1;
			ev.value = d.evidence[f.id] ?? "";
			ev.addEventListener("input", () => (d.evidence[f.id] = ev.value));
		}
	}
}

/** Empty record for a paper without extraction note. */
export function emptyRecord(project: string, schema: ProjectSchema): ExtractionRecord {
	return { project, schemaVersion: schema.version, extracted: "", included: true, exclusionCriterion: null, values: {}, evidence: {} };
}
