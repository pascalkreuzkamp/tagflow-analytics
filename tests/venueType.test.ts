import { describe, expect, it } from "vitest";
import { resolveField } from "../src/data/fields";
import { venueType } from "../src/data/venueType";
import { loadCorpus } from "./helpers";

describe("venue type", () => {
	it.each([
		[{ venue: "39th Conference on Neural Information Processing Systems (NeurIPS 2025)" }, "conference"],
		[{ venue: "ICLR 2026" }, "conference"],
		[{ venue: "Robotics: Science and Systems 2026" }, "conference"],
		[{ venue: "NeurIPS 2026 Workshop on Continual World Models (arXiv:2611.1)", publication: "arXiv" }, "workshop"],
		[{ venue: "IEEE Robotics and Automation Letters, Vol. 11" }, "journal"],
		[{ venue: "Transactions on Machine Learning Research (05/2026)" }, "journal"],
		[{ venue: "arXiv:2611.40265v1 [cs.RO]", reviewStatus: "preprint" }, "preprint"],
		[{ venue: "arXiv:2608.29029v3 (under review at ICLR 2027)" }, "preprint"],
		[{ venue: "not reported", publication: "SSRN Electronic Journal", itemType: "journalArticle" }, "preprint"],
		[{ venue: "arXiv:2611.2v1 (Proceedings of Machine Learning Research vol vvv)", reviewStatus: "preprint" }, "preprint"],
		[{ venue: "IEEE (DOI: 10.1109/LRA.2025.3636032); arXiv:2512.01924v1", publication: "IEEE Robotics and Automation Letters", reviewStatus: "peer-reviewed" }, "journal"],
		[{ venue: "arXiv", reviewStatus: "peer-reviewed" }, "unknown"],
		[{ venue: "", publication: "Knowledge-Based Systems", itemType: "journalArticle" }, "journal"],
		[{ itemType: "conferencePaper" }, "conference"],
		// Zotero knows the published version, the extraction read the arXiv PDF
		[{ venue: "arXiv", publication: "2026 IEEE International Conference on Robotics and Automation (ICRA)", itemType: "conferencePaper", reviewStatus: "preprint" }, "conference"],
		[{ venue: "arXiv", publication: "Association for Computing Machinery", itemType: "conferencePaper", reviewStatus: "preprint" }, "conference"],
		[{ venue: "Preprint (arXiv:2602.01780v4)", publication: "ML Research Press", itemType: "conferencePaper", reviewStatus: "preprint" }, "conference"],
		[{ venue: "arXiv", publication: "Advanced Robotics", itemType: "journalArticle", reviewStatus: "preprint" }, "journal"],
		[{ venue: "arXiv:2611.1v1", publication: "arXiv", itemType: "journalArticle", reviewStatus: "preprint" }, "preprint"],
		[{ itemType: "thesis" }, "other"],
		[{}, "unknown"],
	] as const)("%j → %s", (input, want) => {
		expect(venueType(input)).toBe(want);
	});

	it("is a facet of every paper", () => {
		const corpus = loadCorpus();
		expect(resolveField("venue type")).toBe("venue_type");
		expect(corpus.papers.every((p) => p.values.venue_type?.length === 1)).toBe(true);
		expect(corpus.order.venue_type.length).toBeGreaterThan(0);
	});
});
