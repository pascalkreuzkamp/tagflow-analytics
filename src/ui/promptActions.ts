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

const HINT = "In deinen LLM-Chat kopieren und das PDF des Papers anhängen. Die Antwort (der YAML-Block) kommt über „Bearbeiten → YAML einfügen“ zurück.";

/** Links "Prompt: Extraktion · Nachtrag (n) · Screening" for one paper. */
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
	link("Extraktion", `Extraktions-Prompt · ${p.shortName}`, () => extractionPrompt(project, info, today()));
	const missing = record ? supplementFields(record, project.schema) : [];
	if (record && missing.length) {
		row.createSpan({ text: " · " });
		link(`Nachtrag (${missing.length})`, `Nachtrag-Prompt · ${p.shortName}`, () => supplementPrompt(project, info, missing, today(), record.values));
	}
	if (project.criteria.include.length || project.criteria.exclude.length) {
		row.createSpan({ text: " · " });
		link("Screening", `Screening-Prompt · ${p.shortName}`, () => screeningPrompt(project, info));
	}
}

/** Collapsible list of validation issues; nothing if there are none. */
export function renderIssues(parent: HTMLElement, issues: Issue[], open = false) {
	if (!issues.length) return;
	const errors = issues.filter((i) => i.level === "error").length;
	const d = parent.createEl("details", { cls: "tf-issues-box" });
	d.open = open;
	d.createEl("summary", { text: `Prüfung: ${issues.length} Hinweis${issues.length === 1 ? "" : "e"}${errors ? `, ${errors} Fehler` : ""}` });
	const ul = d.createEl("ul", { cls: "tf-issues" });
	for (const i of issues) ul.createEl("li", { cls: i.level === "error" ? "is-error" : "", text: i.message });
}
