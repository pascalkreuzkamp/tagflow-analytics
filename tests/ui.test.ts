// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
import { Modal, installDomHelpers } from "./mocks/obsidian";
import { DataService } from "../src/DataService";
import { DEFAULT_SETTINGS, resolveCitationsPath } from "../src/settings";
import { ResearchView } from "../src/ui/ResearchView";
import { TagflowBlock } from "../src/ui/CodeBlock";
import { FilterView, PaperView } from "../src/ui/SideViews";
import { Session } from "../src/ui/Session";
import { readFixture } from "./helpers";

const EXTRACTION = DEFAULT_SETTINGS.extractionPath;
const PROJECT_NOTE = DEFAULT_SETTINGS.projectPath;

function makeApp(files: Map<string, string>) {
	const notes = JSON.parse(readFixture("notes.json")) as { path: string; frontmatter: Record<string, unknown> }[];
	const fm = new Map(notes.map((n) => [n.path, n.frontmatter]));
	const writes: string[] = [];
	const app = {
		vault: {
			adapter: {
				exists: async (p: string) => files.has(p),
				read: async (p: string) => files.get(p) as string,
				write: async (p: string, t: string) => {
					writes.push(p);
					files.set(p, t);
				},
				mkdir: async (p: string) => {
					writes.push(p + "/");
				},
			},
			getMarkdownFiles: () => notes.map((n) => ({ path: n.path })),
			cachedRead: async (f: { path: string }) => files.get(f.path) ?? "",
			on: () => ({}),
		},
		metadataCache: { getFileCache: (f: { path: string }) => ({ frontmatter: fm.get(f.path) }), on: () => ({}) },
		workspace: {
			on: () => ({}),
			offref: () => undefined,
			trigger: () => undefined,
			openLinkText: async () => undefined,
			requestSaveLayout: () => undefined,
		},
	};
	return { app, writes };
}

describe("UI smoke test (jsdom)", () => {
	const files = new Map<string, string>([
		[EXTRACTION, readFixture("extraction_all.json")],
		[PROJECT_NOTE, readFixture("project-lwm.md")],
		// note body with annotations and a screening note (extraction block removed, data comes from the JSON)
		[
			"Source/Mapping Review - LWM/@anonymousauthorsWhatMustQuantization2026.md",
			readFixture("zotflow/note-with-extraction.md").replace(/<!-- ZF_NOTE_BEG_TFX12345 -->[\s\S]*?<!-- ZF_NOTE_END_TFX12345 -->/, ""),
		],
	]);
	const { app, writes } = makeApp(files);
	const plugin = {
		app,
		settings: { ...DEFAULT_SETTINGS },
		registerEvent: () => undefined,
		register: () => undefined,
		activateView: async () => undefined,
		saveData: async () => undefined,
	} as unknown as ConstructorParameters<typeof DataService>[0];
	(plugin as unknown as { data: DataService }).data = new DataService(plugin);
	const session = new Session(app as never, plugin);
	(plugin as unknown as { session: Session }).session = session;
	let view: ResearchView;
	const errors: unknown[] = [];

	const modals: Modal[] = [];
	beforeAll(async () => {
		installDomHelpers();
		// modals render into the document so the test can click in them
		const open = Modal.prototype.open;
		Modal.prototype.open = function (this: Modal) {
			modals.push(this);
			document.body.appendChild(this.contentEl);
			open.call(this);
		};
		window.addEventListener("error", (e) => errors.push(e.error));
		(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
			observe() {}
			disconnect() {}
		};
		(navigator as unknown as { clipboard: unknown }).clipboard = { writeText: async () => undefined };
		const filterView = new FilterView({ app } as never, plugin as never);
		view = new ResearchView({ app } as never, plugin as never);
		const paperView = new PaperView({ app } as never, plugin as never);
		await filterView.onOpen();
		await view.onOpen();
		await paperView.onOpen();
	});

	const root = () => document.body;
	const text = () => root().textContent ?? "";
	const click = (el: Element | null | undefined) => {
		expect(el, "element to click").toBeTruthy();
		(el as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
	};

	it("lädt Daten und Projektnotiz", () => {
		expect(session.data().corpus.papers).toHaveLength(226);
		expect(session.data().project?.name).toBe("LWM - Mapping Review");
		expect(writes).toEqual([]);
		expect(text()).toContain("226 of 226");
		expect(session.data().problems.filter((p) => p.startsWith("Project") || p.startsWith("Config"))).toEqual([]);
	});

	it("Lücken-Karten zeigen RG2 = 0 und Kontext 6", () => {
		const cards = [...root().querySelectorAll(".tf-gap-card")];
		expect(cards.length).toBe(10);
		const rg2 = cards.find((c) => c.textContent?.includes("RG2")) as HTMLElement;
		const nums = [...rg2.querySelectorAll(".tf-gap-big")].map((e) => e.textContent);
		expect(nums).toEqual(["0", "6"]);
		expect(rg2.querySelector(".tf-gap-status")?.textContent).toBe("open");
	});

	it("Facette: muss / darf nicht, Zähler", () => {
		// groups sit in the collapsed "More fields" section
		const groupsFacet = () => [...root().querySelectorAll(".tf-facet")].find((f) => f.textContent?.startsWith("Groups"));
		expect(groupsFacet()).toBeUndefined();
		click(root().querySelector(".tf-more-head"));
		click(groupsFacet()?.querySelector(".tf-facet-head"));
		const facet = [...root().querySelectorAll(".tf-facet")].find((f) => f.textContent?.startsWith("Groups")) as HTMLElement;
		const value = [...facet.querySelectorAll(".tf-facet-value")].find((v) => v.textContent?.includes("Edge-Hardware")) as HTMLElement;
		expect(value.querySelector(".tf-facet-count")?.textContent).toBe("10");
		click(value);
		expect(session.filtered()).toHaveLength(10);
		expect(text()).toContain("10 of 226");
		const facet2 = [...root().querySelectorAll(".tf-facet")].find((f) => f.textContent?.startsWith("Groups")) as HTMLElement;
		const wc = [...facet2.querySelectorAll(".tf-facet-value")].find((v) => v.textContent?.includes("Gewichtskompression")) as HTMLElement;
		expect(wc.querySelector(".tf-facet-count")?.textContent).toBe("4");
		const v2 = [...facet2.querySelectorAll(".tf-facet-value")].find((v) => v.textContent?.includes("Edge-Hardware")) as HTMLElement;
		click(v2); // → darf nicht
		expect(session.filtered()).toHaveLength(216);
		session.store.reset();
		expect(session.filtered()).toHaveLength(226);
	});

	it("Matrix: Tabelle 3.2, Zellklick, Export", async () => {
		click(root().querySelector('.tf-tab[data-tab="matrix"]'));
		const rows = [...root().querySelectorAll(".tf-matrix tbody tr")];
		expect(rows).toHaveLength(11);
		const e1 = [...rows[0].querySelectorAll("td")].map((c) => c.textContent);
		expect(e1).toEqual(["16", "11", "14", "5", "5", "2", "3", "10", "8", "2", "5"]);
		expect(root().querySelectorAll(".tf-cell.is-gap").length).toBeGreaterThan(5);
		click(rows[0].querySelectorAll(".tf-cell")[3]); // E1 × Edge
		expect(session.store.scope?.keys).toHaveLength(5);
		expect(session.filtered()).toHaveLength(5);
		session.store.setScope(null);
		const exportBtn = [...root().querySelectorAll("button")].find((b) => b.textContent === "Save CSV");
		click(exportBtn);
		await new Promise((r) => setTimeout(r, 10));
		expect(writes.some((w) => w.endsWith(".csv"))).toBe(true);
	});

	it("Lücke → In Matrix zeigen", () => {
		click(root().querySelector('.tf-tab[data-tab="gaps"]'));
		const rg6 = [...root().querySelectorAll(".tf-gap-card")].find((c) => c.textContent?.includes("RG6")) as HTMLElement;
		click([...rg6.querySelectorAll("button")].find((b) => b.textContent === "Show in matrix"));
		expect(root().querySelector(".tf-tab.is-active")?.textContent).toBe("Matrix");
		expect(root().querySelector(".tf-matrix .tf-corner")?.textContent).toContain("D4");
	});

	it("Graph: alle Modi rendern", () => {
		click(root().querySelector('.tf-tab[data-tab="graph"]'));
		expect(root().querySelector(".tf-legend")?.textContent).toContain("Colour = topic");
		const sel = (label: string) =>
			[...root().querySelectorAll(".tf-pane-graph .tf-field")].find((f) => f.textContent?.startsWith(label))?.querySelector("select") as HTMLSelectElement;
		const set = (label: string, value: string) => {
			const s = sel(label);
			s.value = value;
			s.dispatchEvent(new Event("change"));
		};
		set("Mode", "cite");
		expect(root().querySelector(".tf-legend")?.textContent).toContain("No citation data");
		for (const [label, value] of [["Mode", "bipartite"], ["Mode", "sim"], ["Bubbles", "D4_efficiency_method"], ["Bubbles", "cluster"], ["Bubbles", "topic"], ["Colour", "cluster"], ["Outline", "weight_compression"], ["Outside filter", "remove"], ["Size", "degree"]]) {
			set(label, value);
		}
		expect(session.clusters).not.toBeNull();
		expect(root().querySelector(".tf-legend")?.textContent).toContain("Colour = cluster");
		expect(root().querySelector(".tf-legend")?.textContent).toContain("Bubbles: Topic");
	});

	it("Hover-Karte zeigt Nachbarn und Gemeinsamkeiten", async () => {
		const FG = (await import("./mocks/force-graph")).default as unknown as { last: { props: Record<string, (...a: unknown[]) => void>; graphData: () => { nodes: { id: string }[] } } };
		const node = FG.last.graphData().nodes.find((n) => n.id === "KRDETJVJ");
		FG.last.props.onNodeHover(node, null);
		root().querySelector(".tf-graph-canvas")?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 50, clientY: 50 }));
		const card = root().querySelector(".tf-hovercard") as HTMLElement;
		expect(card.classList.contains("is-visible")).toBe(true);
		expect(card.textContent).toContain("Connected to");
		expect(card.textContent).toMatch(/D4 PTQ/);
		FG.last.props.onNodeHover(null, null);
	});

	it("Detail eines Papers mit Cluster", () => {
		session.store.select("ZD8V43VJ");
		const right = root().querySelector(".tf-right") as HTMLElement;
		expect(right.textContent).toContain("What Must Quantization Preserve");
		expect(right.textContent).toContain("Key finding");
		expect(right.textContent).toContain("Cluster");
		expect(right.textContent).toContain("Annotations (2)");
		expect(right.querySelectorAll(".tf-anno")).toHaveLength(2);
		expect(right.textContent).toContain("Kernargument für RG1.");
		expect(right.textContent).toContain("Volltext-Screening: include");
		click(right.querySelector(".tf-anno-swatch"));
		expect(right.querySelectorAll(".tf-anno")).toHaveLength(1);
		session.store.select(null);
	});

	it("Bearbeiten: Formular aus dem Schema, Speichern ohne Freigabe wird abgelehnt", async () => {
		session.store.select("ZD8V43VJ");
		const right = root().querySelector(".tf-right") as HTMLElement;
		click([...right.querySelectorAll("button")].find((b) => b.textContent === "Edit"));
		expect(right.querySelector(".tf-editor")).toBeTruthy();
		const chip = [...right.querySelectorAll(".tf-ed-chip")].find((c) => c.textContent === "QAT") as HTMLElement;
		click(chip);
		expect(chip.classList.contains("is-on")).toBe(true);
		session.store.setFilter({ facets: {}, modes: {}, search: "x" }, null);
		expect(right.querySelector(".tf-editor"), "form survives other updates").toBeTruthy();
		session.store.reset();
		click([...right.querySelectorAll("button")].find((b) => b.textContent === "Save to Zotero"));
		await new Promise((r) => setTimeout(r, 0));
		expect(right.textContent).toContain("network access");
		click([...right.querySelectorAll("button")].find((b) => b.textContent === "Cancel"));
		expect(right.querySelector(".tf-editor")).toBeNull();
		session.store.select(null);
	});

	it("Nachbarn: Vergleichstabelle und Lückenpaare", () => {
		click(root().querySelector('.tf-tab[data-tab="neighbors"]'));
		const rows = [...root().querySelectorAll(".tf-nb-row")].map((r) => (r as HTMLElement).dataset.key);
		expect(rows).toHaveLength(15);
		for (const k of ["ZD8V43VJ", "KRDETJVJ", "TSGKNPA2", "DQ3CMD8R"]) expect(rows).toContain(k);
		expect(text()).toContain("What no neighbour covers");
		expect(root().querySelectorAll(".tf-uncovered li").length).toBeGreaterThan(0);
		session.store.setReference("KRDETJVJ");
		expect(text()).toContain("nearest papers to WM-Quant");
	});

	it("Lesen: Fortschritt und Vorschläge", () => {
		click(root().querySelector('.tf-tab[data-tab="reading"]'));
		expect(text()).toContain("read (");
		expect(text()).toContain("Read next");
		expect(root().querySelectorAll(".tf-suggest li").length).toBe(25);
		expect(root().querySelectorAll(".tf-read-topics tr").length).toBeGreaterThan(3);
	});

	it("Zeit", () => {
		click(root().querySelector('.tf-tab[data-tab="time"]'));
		expect(root().querySelectorAll(".tf-chart rect").length).toBeGreaterThan(10);
		expect(text()).toContain("Momentum");
		// bars and legend are coloured by topic index
		const bars = [...root().querySelectorAll(".tf-chart rect.tf-bar-topic")];
		expect(bars.length).toBeGreaterThan(10);
		expect(bars.every((r) => r.getAttribute("data-topic-idx") !== null)).toBe(true);
		expect(new Set(bars.map((r) => r.getAttribute("data-topic-idx"))).size).toBe(11);
		expect(root().querySelectorAll(".tf-chart-legend [data-topic-idx]").length).toBe(11);
	});

	it("Favorites: star in the detail bar, facet and stored per project", async () => {
		session.store.select("ZD8V43VJ");
		const right = root().querySelector(".tf-right") as HTMLElement;
		click([...right.querySelectorAll("button")].find((b) => b.textContent === "☆ Favorite"));
		await new Promise((r) => setTimeout(r, 0));
		expect(plugin.settings.favorites["LWM - Mapping Review"]).toEqual(["ZD8V43VJ"]);
		const paper = session.data().corpus.byKey.get("ZD8V43VJ");
		expect(paper?.values.favorite).toEqual(["favorite"]);
		const facet = [...root().querySelectorAll(".tf-facet")].find((f) => f.textContent?.startsWith("Favorites")) as HTMLElement;
		expect(facet).toBeTruthy();
		const btn = [...(root().querySelector(".tf-right") as HTMLElement).querySelectorAll("button")].find((b) => b.textContent === "★ Favorite");
		expect(btn).toBeTruthy();
		click(btn);
		await new Promise((r) => setTimeout(r, 0));
		expect(plugin.settings.favorites["LWM - Mapping Review"]).toEqual([]);
	});

	it("Citations tab: candidates from citations.json, reference list in the paper view", async () => {
		click(root().querySelector('.tf-tab[data-tab="citations"]'));
		expect(text()).toContain("No citation data yet.");
		expect(text()).toContain("Fetching citations needs network access");
		const outside = { s2: "x1", title: "Outside work cited by two corpus papers", year: 2023 };
		const store = {
			version: 2,
			generated: "2026-12-14T10:00:00Z",
			papers: {
				ZD8V43VJ: { fetched: "2026-12-14", via: "s2:arxiv", refs: [{ title: "WM-Quant: Rollout-Aware Post-Training Quantization for JEPA-Style World Models" }, outside], citedBy: [] },
				TSGKNPA2: { fetched: "2026-12-14", via: "s2:doi", refs: [outside], citedBy: [] },
			},
			unresolved: {},
			ignored: [],
		};
		files.set(resolveCitationsPath(plugin.settings), JSON.stringify(store));
		await plugin.data.reload();
		expect(session.data().citations?.edges).toContainEqual({ from: "ZD8V43VJ", to: "KRDETJVJ", via: "s2" });
		expect(text()).toContain("Citation data for 2 of 226 papers");
		const rows = [...root().querySelectorAll(".tf-cand-table tbody tr")];
		expect(rows).toHaveLength(1);
		expect(rows[0].textContent).toContain("Outside work cited by two corpus papers");
		session.store.select("ZD8V43VJ");
		const right = root().querySelector(".tf-right") as HTMLElement;
		expect(right.textContent).toContain("All references (2, 1 in library)");
		files.delete(resolveCitationsPath(plugin.settings));
		await plugin.data.reload();
	});

	const lastModal = () => modals[modals.length - 1].contentEl;
	const buttonIn = (el: Element, label: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === label);

	it("Paper: Prompt-Links und Prüfung", () => {
		session.store.select("ZD8V43VJ");
		const right = root().querySelector(".tf-right") as HTMLElement;
		const links = right.querySelector(".tf-prompt-links") as HTMLElement;
		expect(links.textContent).toContain("Extraction");
		click([...links.querySelectorAll("a")].find((a) => a.textContent === "Extraction"));
		const prompt = (lastModal().querySelector("textarea") as HTMLTextAreaElement).value;
		expect(prompt).toContain("Zotero key: ZD8V43VJ");
		expect(prompt).toContain("### D4_efficiency_method");
		expect(prompt).toContain("## Answer template");
		lastModal().remove();
		session.store.select(null);
	});

	it("Bearbeiten: YAML einfügen übernimmt Felder in das Formular", async () => {
		const tick = () => new Promise((r) => setTimeout(r, 0));
		session.store.select("ZD8V43VJ");
		const right = root().querySelector(".tf-right") as HTMLElement;
		click(buttonIn(right, "Edit"));
		click(buttonIn(right, "Paste YAML"));
		const modal = lastModal();
		const ta = modal.querySelector("textarea") as HTMLTextAreaElement;
		ta.value = "```yaml\nproject: anderes Projekt\nD15_code: announced\n```";
		click(buttonIn(modal, "Apply"));
		await tick();
		expect(modal.textContent).toContain("anderes Projekt");
		ta.value = "Antwort:\n```yaml\nschema_version: 1\nD15_code: announced\n```";
		click(buttonIn(modal, "Apply"));
		await tick();
		modal.remove();
		const sel = [...right.querySelectorAll(".tf-ed-field")].find((f) => f.textContent?.startsWith("D15"))?.querySelector("select") as HTMLSelectElement;
		expect(sel.value).toBe("announced");
		click(buttonIn(right, "Cancel"));
		session.store.select(null);
	});

	it("Schema: Tabelle, Prüfung, Feld umbenennen legt Alias an und erhöht die Version", async () => {
		click(root().querySelector('.tf-tab[data-tab="schema"]'));
		const pane = root().querySelector(".tf-pane-schema") as HTMLElement;
		const project = session.data().project!;
		expect(pane.querySelectorAll(".tf-schema-table tbody tr")).toHaveLength(project.schema.fields.length);
		expect(pane.textContent).toContain(`version ${project.schema.version}`);
		expect(pane.textContent).toContain("Extraction checks");
		const row = [...pane.querySelectorAll(".tf-schema-table tbody tr")].find((r) => r.querySelector("strong")?.textContent === "D15") as HTMLElement;
		click(buttonIn(row, "Edit"));
		const modal = lastModal();
		const input = [...modal.querySelectorAll(".tf-fm-table input")].find((i) => (i as HTMLInputElement).value === "announced") as HTMLInputElement;
		input.value = "announced only";
		input.dispatchEvent(new Event("input"));
		click(buttonIn(modal, "Save"));
		await new Promise((r) => setTimeout(r, 20));
		modal.remove();
		expect(writes).toContain(PROJECT_NOTE);
		const note = files.get(PROJECT_NOTE) as string;
		expect(note).toContain("schema-version: 2");
		expect(note).toMatch(/aliases:\n\s+announced: announced only/);
		const s = session.data();
		expect(s.project?.schema.version).toBe(2);
		expect(s.project?.schema.fields.find((f) => f.short === "D15")?.since).toBe(2);
		// existing values count under the new name
		expect(s.corpus.papers.filter((p) => p.raw.D15_code?.includes("announced only")).length).toBe(29);
	});

	it("Code block: matrix as heat table, papers as Markdown, wrong project, live update", async () => {
		const make = (src: string) => {
			const el = document.createElement("div");
			const b = new TagflowBlock(el, plugin as never, src, "Notes/x.md");
			b.load();
			return el;
		};
		const m = make("view: matrix\npreset: topic_x_features");
		expect(m.querySelectorAll("td.tf-cell").length).toBeGreaterThan(20);
		expect(m.querySelector(".tf-block-head")?.textContent).toContain("included papers");
		const p = make("view: papers\nfilter:\n  topic: E1\nlimit: 2");
		expect(p.querySelector(".md")?.textContent).toMatch(/^\| Paper \| Year \| Topic \| Title \|/);
		const t = make("view: timeline");
		expect(t.querySelector("svg rect")).not.toBeNull();
		const w = make("project: Other project\nview: gaps");
		expect(w.querySelector(".tf-block-warn")?.textContent).toContain("Other project");
		const bad = make("view: papers\nfilter: {topic: E99}");
		expect(bad.querySelector(".tf-block-warn")?.textContent).toBe('filter: no value "E99" in Topic');
		const y = make("view: [");
		expect(y.textContent).toMatch(/invalid YAML/);
		// re-renders on new data
		p.empty();
		await plugin.data.reload();
		expect(p.querySelector(".md")).not.toBeNull();
	});

	it("Static export writes into Export next to the project note", async () => {
		const before = writes.length;
		const paths = await plugin.data.exportProject("2026-12-14");
		const dir = PROJECT_NOTE.slice(0, PROJECT_NOTE.lastIndexOf("/")) + "/Export";
		expect(paths).toEqual([`${dir}/Timeline by topic.svg`, `${dir}/Overview.md`, `${dir}/Papers.md`]);
		expect(writes.slice(before)).toContain(dir + "/");
		expect(files.get(`${dir}/Overview.md`)).toContain("## Matrices");
	});

	it("Views: save tab, its settings and the filter, jump back to it", async () => {
		click(root().querySelector('.tf-tab[data-tab="graph"]'));
		const graphSel = (label: string) =>
			[...root().querySelectorAll(".tf-pane-graph .tf-field")].find((f) => f.textContent?.startsWith(label))?.querySelector("select") as HTMLSelectElement;
		const set = (s: HTMLSelectElement, value: string) => {
			s.value = value;
			s.dispatchEvent(new Event("change"));
		};
		set(graphSel("Bubbles"), "topic");
		const topic = session.data().corpus.order.topic[0];
		session.store.setFilter({ facets: { topic: { [topic]: 1 } }, modes: {}, search: "" }, null);
		click(root().querySelector('.tf-views button[aria-label^="Save view"]'));
		await (modals[modals.length - 1] as unknown as { onSubmit: (v: string) => Promise<void> }).onSubmit("Topic islands");
		const note = files.get(PROJECT_NOTE) ?? "";
		expect(note).toContain("label: Topic islands");
		expect(note).toContain("tab: graph");
		expect(note).toContain("bubbleField: topic");
		// the filter panel lists only filter presets, not views
		const filterOpts = [...document.querySelectorAll(".tf-preset-row option")].map((o) => o.textContent);
		expect(filterOpts).not.toContain("Topic islands");

		// change everything, then jump back
		set(graphSel("Bubbles"), "");
		session.store.reset();
		click(root().querySelector('.tf-tab[data-tab="matrix"]'));
		const views = root().querySelector(".tf-views-select") as HTMLSelectElement;
		expect([...views.options].map((o) => o.textContent)).toContain("Topic islands");
		set(views, "view_topic_islands");
		expect(root().querySelector(".tf-tab.is-active")?.textContent).toBe("Graph");
		expect(graphSel("Bubbles").value).toBe("topic");
		expect(session.store.filter.facets.topic).toEqual({ [topic]: 1 });
		session.store.reset();
	});

	it("schreibt nie in die Extraktion", () => {
		expect(writes).not.toContain(EXTRACTION);
		expect(errors).toEqual([]);
		const exportDir = PROJECT_NOTE.slice(0, PROJECT_NOTE.lastIndexOf("/")) + "/Export/";
		expect(writes.every((w) => w === PROJECT_NOTE || w.startsWith(exportDir) || w.endsWith(".json"))).toBe(true);
		expect(writes.some((w) => w.startsWith(DEFAULT_SETTINGS.notesFolder + "/"))).toBe(false);
	});
});
