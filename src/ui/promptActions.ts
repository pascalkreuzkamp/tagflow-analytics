import type { ExtractionRecord } from "../data/extraction";
import type { Project } from "../data/project";
import { PaperInfo, extractionPrompt, screeningPrompt, supplementPrompt } from "../data/prompts";
import { Issue, supplementFields, validateRecord } from "../data/validate";
import type { Paper } from "../types";
import type { ViewContext } from "./common";
import { CopyTextModal } from "./TextModal";

export function paperInfo(p: Paper): PaperInfo {
	return { key: p.key, title: p.note?.title || p.title, creators: p.note?.creators ?? [], year: p.year, doi: p.note?.doi ?? "" };
}

export function today(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Codes of all screening criteria ("IC1", "EC2" …). */
export function criteriaCodes(project: Project): string[] {
	const inc = project.criteria.include.map((t, i) => /^([A-Z]+\d+)\s*[:.]/.exec(t)?.[1] ?? `IC${i + 1}`);
	return [...inc, ...project.criteria.exclude.map((e) => e.id)];
}

export function checkRecord(project: Project, r: ExtractionRecord): Issue[] {
	return validateRecord(r, project, { criteria: criteriaCodes(project) });
}

const HINT = "Copy into your LLM chat and attach the PDF of the paper. Bring the answer (the YAML block) back with Edit → Paste YAML.";

/** Links "Prompt: Extraction · Supplement (n) · Screening" for one paper. */
export function renderPromptLinks(parent: HTMLElement, ctx: ViewContext, project: Project, p: Paper, record: ExtractionRecord | null) {
	const row = parent.createDiv({ cls: "tf-prompt-links tf-small" });
	row.createSpan({ cls: "tf-muted", text: "Prompt: " });
	const link = (text: string, title: string, make: () => string) => {
		const a = row.createEl("a", { text, href: "#" });
		a.addEventListener("click", (ev) => {
			ev.preventDefault();
			new CopyTextModal(ctx.app, title, make(), HINT).open();
		});
	};
	const info = paperInfo(p);
	link("Extraction", `Extraction prompt · ${p.shortName}`, () => extractionPrompt(project, info, today()));
	const missing = record ? supplementFields(record, project.schema) : [];
	if (record && missing.length) {
		row.createSpan({ text: " · " });
		link(`Supplement (${missing.length})`, `Supplement prompt · ${p.shortName}`, () => supplementPrompt(project, info, missing, today(), record.values));
	}
	if (project.criteria.include.length || project.criteria.exclude.length) {
		row.createSpan({ text: " · " });
		link("Screening", `Screening prompt · ${p.shortName}`, () => screeningPrompt(project, info));
	}
}

/** Collapsible list of validation issues; nothing if there are none. */
export function renderIssues(parent: HTMLElement, issues: Issue[], open = false) {
	if (!issues.length) return;
	const errors = issues.filter((i) => i.level === "error").length;
	const d = parent.createEl("details", { cls: "tf-issues-box" });
	d.open = open;
	d.createEl("summary", { text: `Check: ${issues.length} issue${issues.length === 1 ? "" : "s"}${errors ? `, ${errors} error${errors === 1 ? "" : "s"}` : ""}` });
	const ul = d.createEl("ul", { cls: "tf-issues" });
	for (const i of issues) ul.createEl("li", { cls: i.level === "error" ? "is-error" : "", text: i.message });
}
