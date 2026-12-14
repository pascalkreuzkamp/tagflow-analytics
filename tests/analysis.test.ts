import { describe, expect, it } from "vitest";
import { evaluateGaps } from "../src/analysis/gaps";
import { arrange, cellClass, crossTab } from "../src/analysis/matrix";
import { coverage, profileValues, uncoveredCombinations } from "../src/analysis/cooccurrence";
import {
	SimilarityMatrix, clusterProfile, findBridges, knnEdges, labelPropagation, normalizeProfile,
	paperItem, profileItem, resolveWeights,
} from "../src/analysis/similarity";
import { timeline } from "../src/analysis/timeline";
import { DEFAULT_MATRIX_PRESETS, lwmConfig } from "./fixtures/lwm-config";
import { resolveField } from "../src/data/fields";
import { orderedValues } from "../src/data/store";
import { matrixToMarkdown } from "../src/export";
import { loadCorpus, parseMarkdownTable, readFixture } from "./helpers";

const corpus = loadCorpus();
const config = lwmConfig();

function presetMatrix(id: string) {
	const p = DEFAULT_MATRIX_PRESETS.find((x) => x.id === id);
	if (!p) throw new Error(id);
	const rf = resolveField(p.rows.field) as string;
	const cf = resolveField(p.cols.field) as string;
	const rows = p.rows.values ?? orderedValues(corpus.papers, rf, corpus.order[rf]);
	const cols = p.cols.values ?? orderedValues(corpus.papers, cf, corpus.order[cf]);
	return crossTab(corpus.papers, rf, cf, rows, cols);
}

describe("Matrix-Presets reproduzieren das Mapping Review", () => {
	it("Tabelle 3.2 Thema × Merkmale, jede Zelle", () => {
		const m = presetMatrix("topic_x_features");
		const t = parseMarkdownTable(readFixture("table-3.2.md"));
		const body = t.rows.filter((r) => r[0] !== "Total");
		expect(m.rows).toHaveLength(body.length);
		body.forEach((r, i) => {
			expect(m.rows[i].slice(0, 2)).toBe(r[0].slice(0, 2));
			expect([m.rowTotals[i], ...m.counts[i]]).toEqual(r.slice(1).map(Number));
		});
		const total = t.rows.find((r) => r[0] === "Total") as string[];
		expect([m.total, ...m.colTotals]).toEqual(total.slice(1).map(Number));
	});
	it("Tabelle 3.3 D4 × Lückenmerkmale, jede Zelle", () => {
		const m = presetMatrix("d4_x_gaps");
		const t = parseMarkdownTable(readFixture("table-3.3.md"));
		expect(m.rows).toHaveLength(t.rows.length);
		t.rows.forEach((r, i) => {
			expect([m.rowTotals[i], ...m.counts[i]], `${r[0]}`).toEqual(r.slice(1).map(Number));
		});
	});
	it("Zelle zählt mehrwertige Paper in jeder passenden Zelle", () => {
		const m = presetMatrix("d4_x_d7");
		const r = m.rows.indexOf("PTQ");
		const sum = m.counts[r].reduce((a, b) => a + b, 0);
		expect(m.rowTotals[r]).toBe(12);
		expect(sum).toBeGreaterThanOrEqual(12);
	});
	it("Ausblenden, Sortieren, Lückenklassen, Markdown", () => {
		const m = arrange(presetMatrix("d4_x_gaps"), { hideEmpty: true, sort: "total" });
		expect(m.rows[0]).toBe("none");
		expect(m.rows).not.toContain("QAT");
		expect(cellClass(0, 2)).toBe("gap");
		expect(cellClass(2, 2)).toBe("thin");
		expect(cellClass(3, 2)).toBe("filled");
		const md = matrixToMarkdown(presetMatrix("topic_x_features"), (_f, v) => v, "abs", "Topic");
		expect(md.split("\n")[2]).toContain("| 16 | 11 | 14 | 5 | 5 | 2 | 3 | 10 | 8 | 2 | 5 |");
	});
});

describe("Lücken-Cockpit", () => {
	const res = new Map(evaluateGaps(config.gaps, corpus.papers, config.groups, corpus.byKey).map((r) => [r.gap.id, r]));
	const ks = (id: string, which: "hits" | "context") => (res.get(id)?.[which] ?? []).map((p) => p.key).sort();
	it("RG2 = 0, Kontext 6", () => {
		expect(res.get("RG2")?.status).toBe("open");
		expect(ks("RG2", "hits")).toEqual([]);
		expect(ks("RG2", "context")).toEqual(["5NA3HNRL", "6CYZ2NEQ", "EVNDEFFN", "KMTJPMLD", "PQSULQRJ", "RNC6ALPI"]);
	});
	it("RG6: Edge-HW 10, davon 4 mit Gewichtskompression", () => {
		expect(res.get("RG6")?.context).toHaveLength(10);
		expect(ks("RG6", "hits")).toEqual(["4G27LMUU", "GB94ZBP8", "KRDETJVJ", "R3ZCFCLF"]);
	});
	it("RG1 je Methode", () => {
		expect(res.get("RG1-PTQ")?.hits).toHaveLength(12);
		expect(res.get("RG1-PTQ")?.status).toBe("covered");
		expect(res.get("RG1-pruning")?.status).toBe("thin");
		expect(res.get("RG1-QAT")?.status).toBe("open");
	});
	it("RG5 = Ebene A ∧ Kompression, manuelle Karten", () => {
		expect(res.get("RG5")?.context).toHaveLength(7);
		expect(res.get("Z2")?.status).toBe("manual");
		expect(ks("Z2", "hits")).toEqual(["FLSVPBBN"]);
		expect(res.get("RG3")?.missing).toEqual([]);
	});
	it("berichtet die Zahlen für RG3 und RG4", () => {
		for (const id of ["RG3", "RG4", "RG5", "Z1"]) {
			const r = res.get(id);
			console.log(id, r?.status, r?.hits.length, r?.context?.length, r?.hits.map((p) => p.key).join(","), "| ctx", r?.context?.map((p) => p.key).join(","));
		}
	});
});

describe("Ähnlichkeit und Nachbarn", () => {
	const fields = resolveWeights(config.similarity.weights);
	const items = [profileItem("__planned__", config.planned_paper, fields), ...corpus.papers.map((p) => paperItem(p, fields))];
	const m = new SimilarityMatrix(items, fields);
	it("Nachbarn des geplanten Papers", () => {
		const nb = m.neighbors(0, 15).map((x) => m.items[x.index].key);
		console.log("planned neighbours", m.neighbors(0, 15).map((x) => `${m.items[x.index].key} ${x.sim.toFixed(3)}`).join(", "));
		const top = nb.slice(0, 15);
		for (const k of ["ZD8V43VJ", "KRDETJVJ", "TSGKNPA2", "DQ3CMD8R"]) expect(top, k).toContain(k);
	});
	it("kNN-Graph, Brücken, Cluster", () => {
		const edges = knnEdges(m, 5, 0.3);
		const cl = labelPropagation(items.map((i) => i.key), edges);
		const bridges = findBridges(m, 5, 0.3, 0.6);
		const sizes = new Map<number, number>();
		for (const c of cl.values()) sizes.set(c, (sizes.get(c) ?? 0) + 1);
		const sims = Array.from(m.values).filter((v) => v < 1);
		sims.sort((a, b) => a - b);
		console.log("edges", edges.length, "clusters", sizes.size, [...sizes.values()].slice(0, 12).join(","), "bridges", bridges.size,
			"sim quantiles", [0.5, 0.9, 0.99].map((q) => sims[Math.floor(q * sims.length)].toFixed(2)).join("/"));
		expect(edges.length).toBeGreaterThan(200);
		expect(sizes.size).toBeGreaterThan(1);
		const c0 = corpus.papers.filter((p) => cl.get(p.key) === 0);
		expect(clusterProfile(c0, corpus.papers, ["topic", "D4_efficiency_method"]).length).toBeGreaterThan(0);
	});
	it("Profil normalisiert Kurzformen", () => {
		const prof = normalizeProfile(config.planned_paper);
		expect(prof.D9_measurement_levels).toEqual(["A", "B", "D2", "E"]);
		expect(prof.X_efficiency_x_robustness).toEqual(["yes"]);
	});
});

describe("Was kein Nachbar abdeckt", () => {
	it("findet die PTQ × visuelle Verschiebung-Lücke", () => {
		const prof = normalizeProfile(config.planned_paper);
		delete prof.topic;
		const vals = profileValues(prof, corpus.papers);
		const res = uncoveredCombinations(vals, corpus.papers);
		const names = res.pairs.map((p) => p.values.map((v) => v.value).join(" + "));
		console.log("absent", res.absent.map((v) => v.value), "pairs", names.slice(0, 12), "triples", res.triples.slice(0, 5).map((t) => t.values.map((v) => v.value).join(" + ")));
		expect(names.some((n) => n.includes("PTQ") && n.includes("lighting"))).toBe(true);
		expect(coverage(["a", "b"], ["a", "b", "c"])).toBe("full");
		expect(coverage(["a", "b"], ["a"])).toBe("partial");
		expect(coverage(["a"], ["c"])).toBe("none");
		expect(coverage([], ["c"])).toBeNull();
	});
});

describe("Zeit", () => {
	it("verteilt alle datierten Paper", () => {
		const t = timeline(corpus.papers, "topic", corpus.order.topic, "month");
		const sum = t.totals.reduce((a, b) => a + b, 0);
		expect(sum + t.undated).toBe(226);
		console.log("timeline buckets", t.buckets.length, t.buckets[0], t.buckets[t.buckets.length - 1], "yearOnly", t.yearOnly, "undated", t.undated);
	});
});

import { bubbleGroups, convexHull } from "../src/analysis/hulls";

describe("Bubbles", () => {
	it("konvexe Hülle", () => {
		const h = convexHull([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 0, y: 2 }]);
		expect(h).toHaveLength(4);
		expect(convexHull([{ x: 1, y: 1 }])).toHaveLength(1);
	});
	it("Gruppen nach Wert, ohne none/other, größte zuerst", () => {
		const b = bubbleGroups(corpus.papers, "D4_efficiency_method", 3, 5);
		expect(b[0].value).toBe("efficient rollout");
		expect(b.map((x) => x.value)).not.toContain("none");
		expect(b.find((x) => x.value === "PTQ")).toBeUndefined(); // 12 < Platz 5
		expect(bubbleGroups(corpus.papers, "D4_efficiency_method", 12, 20).find((x) => x.value === "PTQ")?.keys).toHaveLength(12);
	});
});

describe("bubble shapes", () => {
	it("round the hull of the core and leave a stray point outside", async () => {
		const { bubbleShape } = await import("../src/analysis/hulls");
		const pts = [
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
			{ x: 0, y: 10 },
			{ x: 10, y: 10 },
			{ x: 500, y: 500 },
		];
		const b = bubbleShape(pts, 5);
		expect(b?.outliers).toEqual([4]);
		expect(b?.hull).toHaveLength(4);
		expect(b?.centre).toEqual({ x: 5, y: 5 });
		expect(b?.top.y).toBe(-5);
		// each corner turns by a quarter circle, all in the same direction: a closed rounded square
		const turn = (b?.corners ?? []).map((c) => {
			let t = c.to - c.from;
			if (b?.anticlockwise) t = -t;
			return ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
		});
		turn.forEach((t) => expect(t).toBeCloseTo(Math.PI / 2));
		// the corner arc of (0,0) points away from the centre (towards -x, -y)
		const i0 = (b?.hull ?? []).findIndex((p) => p.x === 0 && p.y === 0);
		const c0 = b?.corners[i0];
		const mid = Math.atan2(Math.sin(c0!.from) + Math.sin(c0!.to), Math.cos(c0!.from) + Math.cos(c0!.to));
		expect(mid).toBeCloseTo((-3 * Math.PI) / 4);
		const one = bubbleShape([{ x: 3, y: 4 }], 10);
		expect(one?.corners).toEqual([{ from: 0, to: 2 * Math.PI }]);
		expect(bubbleShape([], 1)).toBeNull();
	});
});
