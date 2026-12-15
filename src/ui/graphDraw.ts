/** Canvas helpers for the graph. Colours come from CSS variables (styles.css), so light and dark themes work. */

export type Shape = "circle" | "square" | "diamond" | "triangle" | "hexagon" | "star";

/** Shapes in the order they are given to the values of the shape field. */
export const SHAPES: Shape[] = ["circle", "square", "diamond", "triangle", "star"];

/** Shape of a paper: first of its values in the order of `values`; hexagon = none or other. */
export function shapeOf(paperValues: string[], values: string[]): Shape {
	for (let i = 0; i < Math.min(values.length, SHAPES.length); i++) if (paperValues.includes(values[i])) return SHAPES[i];
	return "hexagon";
}

export function drawShape(c: CanvasRenderingContext2D, shape: Shape, x: number, y: number, r: number, strokeOnly = false) {
	c.beginPath();
	switch (shape) {
		case "square":
			c.rect(x - r * 0.88, y - r * 0.88, r * 1.76, r * 1.76);
			break;
		case "diamond":
			c.moveTo(x, y - r * 1.15);
			c.lineTo(x + r * 1.15, y);
			c.lineTo(x, y + r * 1.15);
			c.lineTo(x - r * 1.15, y);
			c.closePath();
			break;
		case "triangle":
			c.moveTo(x, y - r * 1.2);
			c.lineTo(x + r * 1.1, y + r * 0.75);
			c.lineTo(x - r * 1.1, y + r * 0.75);
			c.closePath();
			break;
		case "hexagon":
			for (let i = 0; i < 6; i++) {
				const a = (Math.PI / 3) * i - Math.PI / 2;
				const px = x + r * Math.cos(a);
				const py = y + r * Math.sin(a);
				if (i === 0) c.moveTo(px, py);
				else c.lineTo(px, py);
			}
			c.closePath();
			break;
		case "star":
			for (let i = 0; i < 10; i++) {
				const rr = i % 2 === 0 ? r : r * 0.45;
				const a = (Math.PI / 5) * i - Math.PI / 2;
				const px = x + rr * Math.cos(a);
				const py = y + rr * Math.sin(a);
				if (i === 0) c.moveTo(px, py);
				else c.lineTo(px, py);
			}
			c.closePath();
			break;
		default:
			c.arc(x, y, r, 0, 2 * Math.PI);
	}
	if (strokeOnly) c.stroke();
	else c.fill();
}

export interface Palette {
	/** Colour per topic index (wraps around). */
	topic: string[];
	cluster: string[];
	text: string;
	faint: string;
	edge: string;
	cite: string;
	planned: string;
	outline: string;
	bridge: string;
	excluded: string;
	valueFill: string;
	/** Interface font family for canvas text. */
	font: string;
	background: string;
	reading: Record<"done" | "active" | "open" | "skip", string>;
	/** AI style level → colour. */
	ai: Record<"high" | "medium" | "low" | "none", string>;
}


export function readPalette(el: HTMLElement): Palette {
	const cs = getComputedStyle(el);
	const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || cs.getPropertyValue(fallback).trim() || "gray";
	const topic: string[] = [];
	for (let i = 0; i < 11; i++) topic.push(v(`--tf-topic-${i}`, "--text-accent"));
	topic.push(v("--tf-cat-11", "--text-accent"));
	const cluster: string[] = [];
	for (let i = 0; i < 12; i++) cluster.push(v(`--tf-cat-${i}`, "--text-accent"));
	return {
		topic,
		cluster,
		text: v("--text-normal", "--text-normal"),
		faint: v("--text-faint", "--text-faint"),
		edge: v("--tf-edge", "--text-muted"),
		cite: v("--tf-cite", "--color-orange"),
		planned: v("--tf-planned", "--text-accent"),
		outline: v("--tf-outline", "--text-accent"),
		bridge: v("--tf-bridge", "--text-normal"),
		excluded: v("--tf-excluded", "--text-faint"),
		valueFill: v("--tf-value-fill", "--background-secondary"),
		font: cs.getPropertyValue("--font-interface").trim() || "sans-serif",
		background: v("--background-primary", "--background-primary"),
		reading: {
			done: v("--tf-read-done", "--color-green"),
			active: v("--tf-read-active", "--color-yellow"),
			open: v("--tf-read-open", "--text-faint"),
			skip: v("--tf-read-skip", "--color-red"),
		},
		ai: {
			high: v("--tf-ai-high", "--color-red"),
			medium: v("--tf-ai-medium", "--color-orange"),
			low: v("--tf-ai-low", "--color-green"),
			none: v("--tf-ai-none", "--text-faint"),
		},
	};
}
