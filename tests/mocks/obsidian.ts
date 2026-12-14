/* Minimal stand-in for the Obsidian API, enough to render the views in jsdom. */
type Attrs = { cls?: string; text?: string; type?: string; value?: string; placeholder?: string; attr?: Record<string, string> };

function applyAttrs(el: HTMLElement, o?: Attrs | string) {
	if (!o) return;
	if (typeof o === "string") {
		el.className = o;
		return;
	}
	if (o.cls) el.className = o.cls;
	if (o.text !== undefined) el.textContent = o.text;
	if (o.type) el.setAttribute("type", o.type);
	if (o.value !== undefined) (el as HTMLInputElement).value = o.value;
	if (o.placeholder) el.setAttribute("placeholder", o.placeholder);
	for (const [k, v] of Object.entries(o.attr ?? {})) el.setAttribute(k, v);
}

export function installDomHelpers() {
	const P = HTMLElement.prototype as unknown as Record<string, unknown>;
	const E = Element.prototype as unknown as Record<string, unknown>;
	P.createEl = function (this: HTMLElement, tag: string, o?: Attrs) {
		const el = document.createElement(tag);
		applyAttrs(el, o);
		this.appendChild(el);
		return el;
	};
	P.createDiv = function (this: HTMLElement, o?: Attrs) {
		return (this as unknown as { createEl: (t: string, o?: Attrs) => HTMLElement }).createEl("div", o);
	};
	P.createSpan = function (this: HTMLElement, o?: Attrs) {
		return (this as unknown as { createEl: (t: string, o?: Attrs) => HTMLElement }).createEl("span", o);
	};
	E.empty = function (this: Element) {
		while (this.firstChild) this.removeChild(this.firstChild);
	};
	P.setText = function (this: HTMLElement, t: string) {
		this.textContent = t;
	};
	P.appendText = function (this: HTMLElement, t: string) {
		this.appendChild(document.createTextNode(t));
	};
	E.addClass = function (this: Element, ...c: string[]) {
		this.classList.add(...c.flatMap((x) => x.split(" ").filter(Boolean)));
	};
	E.removeClass = function (this: Element, ...c: string[]) {
		this.classList.remove(...c);
	};
	E.toggleClass = function (this: Element, c: string, v: boolean) {
		this.classList.toggle(c, v);
	};
	E.hasClass = function (this: Element, c: string) {
		return this.classList.contains(c);
	};
	E.setAttr = function (this: Element, k: string, v: string) {
		this.setAttribute(k, v);
	};
	P.toggle = function (this: HTMLElement, show: boolean) {
		this.style.display = show ? "" : "none";
	};
}

export const notices: string[] = [];
export class Notice {
	constructor(msg: string) {
		notices.push(msg);
	}
}

export function setIcon(el: HTMLElement, name: string) {
	el.setAttribute("data-icon", name);
}

export function setTooltip(el: HTMLElement, text: string) {
	el.setAttribute("data-tooltip", text);
}

export function normalizePath(p: string) {
	return p.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

export function debounce<T extends (...a: unknown[]) => unknown>(fn: T) {
	return fn;
}

export class TAbstractFile {
	constructor(public path: string) {}
}
export class TFile extends TAbstractFile {}

export class Component {
	private cleanups: (() => void)[] = [];
	register(fn: () => void) {
		this.cleanups.push(fn);
	}
	registerEvent() {}
	unload() {
		this.cleanups.forEach((f) => f());
	}
}

export class ItemView extends Component {
	contentEl: HTMLElement;
	app: unknown;
	constructor(public leaf: { app: unknown }) {
		super();
		this.app = leaf.app;
		this.contentEl = document.createElement("div");
		this.contentEl.className = "view-content";
		document.body.appendChild(this.contentEl);
	}
	async setState() {}
}

export class Plugin extends Component {}

export class MarkdownRenderChild extends Component {
	constructor(public containerEl: HTMLElement) {
		super();
	}
	onload() {}
	load() {
		(this as unknown as { onload: () => void }).onload();
	}
}

/** Test stand-in: puts the Markdown text into the element. */
export const MarkdownRenderer = {
	async render(_app: unknown, markdown: string, el: HTMLElement) {
		el.createDiv({ cls: "md", text: markdown });
	},
};
export class PluginSettingTab {}
export class WorkspaceLeaf {}

export class Modal {
	contentEl = document.createElement("div");
	titleEl = document.createElement("div");
	modalEl = document.createElement("div");
	constructor(public app: unknown) {}
	open() {
		(this as unknown as { onOpen: () => void }).onOpen();
	}
	close() {}
}

class Comp {
	inputEl = document.createElement("input");
	setValue() { return this; }
	onChange() { return this; }
	setButtonText() { return this; }
	setCta() { return this; }
	setWarning() { return this; }
	onClick() { return this; }
	addOption() { return this; }
	setPlaceholder() { return this; }
}
export class Setting {
	constructor(_el: HTMLElement) {}
	setName() { return this; }
	setDesc() { return this; }
	setHeading() { return this; }
	addText(cb: (c: Comp) => void) { cb(new Comp()); return this; }
	addButton(cb: (c: Comp) => void) { cb(new Comp()); return this; }
	addDropdown(cb: (c: Comp) => void) { cb(new Comp()); return this; }
	addToggle(cb: (c: Comp) => void) { cb(new Comp()); return this; }
	addSlider(cb: (c: Comp) => void) { cb(new Comp()); return this; }
}

export type EventRef = unknown;
export type ViewStateResult = unknown;
export type App = unknown;

import * as jsyaml from "js-yaml";
export function parseYaml(s: string): unknown {
	return jsyaml.load(s);
}
export function stringifyYaml(v: unknown): string {
	return jsyaml.dump(v, { lineWidth: -1, noRefs: true });
}

export interface MockRequest {
	url: string;
	method?: string;
	headers?: Record<string, string>;
	body?: string;
}
export const requests: MockRequest[] = [];
export let respond: (r: MockRequest) => { status: number; json?: unknown; text?: string; headers?: Record<string, string> } = () => ({ status: 500 });
export function setResponder(fn: typeof respond) {
	respond = fn;
}
export async function requestUrl(r: MockRequest) {
	requests.push(r);
	const res = respond(r);
	return { status: res.status, json: res.json, text: res.text ?? JSON.stringify(res.json ?? ""), headers: res.headers ?? {} };
}
