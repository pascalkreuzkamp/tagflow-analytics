import { App, Modal } from "obsidian";
import { FacetLevel, FieldType, ProjectSchema, SchemaField, makeField } from "../data/schema";
import { ValueRow, applyValueRows, fieldIdError, isStructuralChange, putField } from "../data/schemaEdit";

const TYPES: { value: FieldType; label: string }[] = [
	{ value: "multi", label: "Mehrfachauswahl" },
	{ value: "single", label: "Einfachauswahl" },
	{ value: "text", label: "Text" },
	{ value: "number", label: "Zahl" },
	{ value: "object", label: "Objekt (Schlüssel)" },
];

const FACETS: { value: string; label: string }[] = [
	{ value: "true", label: "oben im Filter" },
	{ value: "more", label: "unter „Weitere Felder“" },
	{ value: "false", label: "kein Filter" },
];

const facetOf = (v: string): FacetLevel => (v === "more" ? "more" : v === "true");

/**
 * Form for one field of the schema. A renamed value becomes an alias, so
 * existing notes keep counting. Changes of type, values or keys raise the
 * schema version (unless unticked); papers coded before then get a supplement prompt.
 */
export class FieldModal extends Modal {
	private draft: SchemaField;
	private rows: ValueRow[];
	private keysText: string;
	private bump = true;

	constructor(
		app: App,
		private schema: ProjectSchema,
		private field: SchemaField | null,
		/** Papers whose (alias-resolved) values contain `value`. */
		private usage: (fieldId: string, value: string) => number,
		private onSave: (schema: ProjectSchema) => Promise<void>
	) {
		super(app);
		this.draft = field ? (JSON.parse(JSON.stringify(field)) as SchemaField) : makeField("", { type: "multi" });
		this.rows = this.draft.values.map((v) => ({ from: v, value: v, description: this.draft.descriptions[v] ?? "" }));
		this.keysText = this.draft.keys.map((k) => (k.label && k.label !== k.key ? `${k.key}: ${k.label}` : k.key)).join("\n");
	}

	onOpen() {
		this.titleEl.setText(this.field ? `Feld ${this.field.short} bearbeiten` : "Neues Feld");
		this.modalEl.addClass("tf-field-modal");
		this.render();
	}

	onClose() {
		this.contentEl.empty();
	}

	private input(parent: HTMLElement, label: string, value: string, onInput: (v: string) => void, opts: { area?: boolean; disabled?: boolean; placeholder?: string } = {}) {
		const w = parent.createDiv({ cls: "tf-fm-row" });
		w.createEl("label", { text: label });
		const el = opts.area ? w.createEl("textarea", { cls: "tf-fm-area" }) : w.createEl("input", { type: "text" });
		el.value = value;
		if (opts.placeholder) el.placeholder = opts.placeholder;
		if (opts.disabled) el.disabled = true;
		el.addEventListener("input", () => onInput(el.value));
		return el;
	}

	private choice(parent: HTMLElement, label: string, options: { value: string; label: string }[], value: string, onChange: (v: string) => void) {
		const w = parent.createDiv({ cls: "tf-fm-row" });
		w.createEl("label", { text: label });
		const sel = w.createEl("select", { cls: "dropdown" });
		for (const o of options) sel.createEl("option", { value: o.value, text: o.label }).selected = o.value === value;
		sel.addEventListener("change", () => onChange(sel.value));
		return sel;
	}

	private flag(parent: HTMLElement, label: string, value: boolean, onChange: (v: boolean) => void) {
		const l = parent.createEl("label", { cls: "tf-check" });
		const c = l.createEl("input", { type: "checkbox" });
		c.checked = value;
		c.addEventListener("change", () => onChange(c.checked));
		l.appendText(" " + label);
		return c;
	}

	private render() {
		const c = this.contentEl;
		c.empty();
		const d = this.draft;
		this.input(c, "ID (Schlüssel im YAML-Block)", d.id, (v) => (d.id = v.trim()), { disabled: !!this.field, placeholder: "z. B. D17_energy" });
		this.input(c, "Kürzel", d.short === d.id ? "" : d.short, (v) => (d.short = v.trim()), { placeholder: "z. B. D17" });
		this.input(c, "Bezeichnung", d.label === d.id ? "" : d.label, (v) => (d.label = v.trim()));
		this.choice(c, "Typ", TYPES, d.type, (v) => {
			d.type = v as FieldType;
			this.render();
		});
		this.input(c, "Frage im Extraktions-Prompt", d.prompt, (v) => (d.prompt = v.trim()), { area: true });

		if (d.type === "single" || d.type === "multi") this.renderValues(c);
		if (d.type === "object") {
			this.input(c, "Schlüssel (je Zeile „schlüssel: Bezeichnung“)", this.keysText, (v) => (this.keysText = v), { area: true });
		}
		if (d.type !== "text") {
			this.input(c, "Werte für „keine Angabe“ (mit Komma)", d.nulls.join(", "), (v) => (d.nulls = v.split(",").map((x) => x.trim()).filter(Boolean)));
		}

		this.choice(c, "Filter", FACETS, String(d.facet), (v) => (d.facet = facetOf(v)));
		const flags = c.createDiv({ cls: "tf-fm-flags" });
		this.flag(flags, "in Matrix und Graph wählbar", d.matrix, (v) => (d.matrix = v));
		this.flag(flags, "Beleg verlangen", d.evidence, (v) => (d.evidence = v));
		this.flag(flags, "im Prompt abfragen", d.ask, (v) => (d.ask = v));
		this.flag(flags, "Schema-Version erhöhen, wenn sich Typ, Werte oder Schlüssel ändern", this.bump, (v) => (this.bump = v));

		const err = c.createDiv({ cls: "tf-fm-error" });
		const bar = c.createDiv({ cls: "tf-ed-bar" });
		const save = bar.createEl("button", { cls: "mod-cta", text: "Speichern" });
		bar.createEl("button", { text: "Abbrechen" }).addEventListener("click", () => this.close());
		save.addEventListener("click", async () => {
			const res = this.result();
			if (typeof res === "string") {
				err.setText(res);
				return;
			}
			save.disabled = true;
			try {
				await this.onSave(res);
				this.close();
			} catch (e) {
				err.setText(e instanceof Error ? e.message : String(e));
				save.disabled = false;
			}
		});
	}

	private renderValues(c: HTMLElement) {
		const box = c.createDiv({ cls: "tf-fm-values" });
		box.createEl("label", { text: "Werte (Umbenennen legt einen Alias an, bestehende Notizen zählen weiter)" });
		const table = box.createEl("table", { cls: "tf-fm-table" });
		this.rows.forEach((r, i) => {
			const tr = table.createEl("tr");
			const v = tr.createEl("td").createEl("input", { type: "text" });
			v.value = r.value;
			v.addEventListener("input", () => (r.value = v.value));
			const desc = tr.createEl("td").createEl("input", { type: "text", placeholder: "Beschreibung für den Prompt" });
			desc.value = r.description;
			desc.addEventListener("input", () => (r.description = desc.value));
			const n = r.from && this.field ? this.usage(this.field.id, r.from) : 0;
			tr.createEl("td", { cls: "tf-muted tf-small", text: n ? `${n} Paper` : "" });
			const del = tr.createEl("td").createEl("button", { text: "×", cls: "tf-btn" });
			del.setAttr("title", n ? `Entfernen: ${n} Paper behalten den Wert, er gilt dann als „nicht im Schema“` : "Entfernen");
			del.addEventListener("click", () => {
				this.rows.splice(i, 1);
				this.render();
			});
			const up = tr.createEl("td").createEl("button", { text: "↑", cls: "tf-btn" });
			up.disabled = i === 0;
			up.addEventListener("click", () => {
				[this.rows[i - 1], this.rows[i]] = [this.rows[i], this.rows[i - 1]];
				this.render();
			});
		});
		box.createEl("button", { text: "+ Wert", cls: "tf-btn" }).addEventListener("click", () => {
			this.rows.push({ from: "", value: "", description: "" });
			this.render();
		});
	}

	/** The new schema, or an error message. */
	result(): ProjectSchema | string {
		const d = this.draft;
		if (!this.field) {
			const e = fieldIdError(d.id, this.schema);
			if (e) return e;
		}
		const short = d.short || d.id;
		const clash = this.schema.fields.find((f) => f.id !== this.field?.id && f.short.toLowerCase() === short.toLowerCase());
		if (clash) return `Kürzel „${short}“ hat schon ${clash.id}.`;
		let f: SchemaField = { ...d, short, label: d.label || short };
		if (d.type === "single" || d.type === "multi") f = { ...f, ...applyValueRows(this.field ?? d, this.rows) };
		else f = { ...f, values: [], descriptions: {} };
		if (d.type === "object") {
			f.keys = this.keysText
				.split("\n")
				.map((l) => l.trim())
				.filter(Boolean)
				.map((l) => {
					const i = l.indexOf(":");
					const key = (i > 0 ? l.slice(0, i) : l).trim();
					return { key, label: (i > 0 ? l.slice(i + 1) : "").trim() || key };
				});
		} else f.keys = [];
		const structural = !this.field || isStructuralChange(this.field, f);
		return putField(this.schema, this.field?.id ?? null, f, structural && this.bump);
	}
}
