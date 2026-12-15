/**
 * Venue type of a paper (journal, conference, workshop, preprint), derived
 * from the extracted venue, Zotero's publication and item type, and the
 * extracted review status. Pure module.
 */
export const VENUE_TYPE_FIELD = "venue_type";
export const VENUE_TYPES = ["journal", "conference", "workshop", "preprint", "other", "unknown"] as const;
export type VenueType = (typeof VENUE_TYPES)[number];

export interface VenueInput {
	/** Venue from the extraction ("arXiv:2611… [cs.RO]", "CoRL 2026" …). */
	venue?: string;
	/** Zotero "publication" (journal, proceedings or repository name). */
	publication?: string;
	/** Zotero item type: journalArticle, conferencePaper, preprint … */
	itemType?: string;
	/** Extracted review status: peer-reviewed, preprint, unclear. */
	reviewStatus?: string;
}

const NOT_YET = /\b(submitted|under review|in review|under submission|work in progress)\b/i;
const WORKSHOP = /\bworkshops?\b/i;
const CONFERENCE =
	/\b(conference|proceedings|symposium|congress|neurips|nips|iclr|icml|corl|icra|iros|cvpr|iccv|eccv|rss|science and systems|aaai|ijcai|l4dc|aistats|uai|wacv|bmvc|emnlp|kdd|pmlr|ml research press|neural information processing systems)\b/i;
const JOURNAL = /\b(journal|transactions|letters|magazine|tmlr|ra-l|science robotics|nature machine intelligence|pattern recognition|knowledge-based systems|advanced robotics)\b/i;
/** Preprint servers, checked before journals ("SSRN Electronic Journal"). */
const SERVER = /\b(research square|preprints\.org|ssrn|zenodo|openreview|techrxiv|biorxiv|medrxiv|chinaxiv)\b/i;
const PREPRINT = /\b(arxiv|preprint|repository)\b/i;
const OTHER = /\b(thesis|dissertation|technical report|tech report|white paper|blog)\b/i;

/** Type a single text names, or null if it names none. */
function typeOfText(text: string): VenueType | null {
	const t = text.trim();
	if (!t || /^not reported$/i.test(t)) return null;
	if (NOT_YET.test(t)) return "preprint";
	if (WORKSHOP.test(t)) return "workshop";
	if (CONFERENCE.test(t)) return "conference";
	if (SERVER.test(t)) return "preprint";
	if (JOURNAL.test(t)) return "journal";
	if (PREPRINT.test(t)) return "preprint";
	if (OTHER.test(t)) return "other";
	return null;
}

const ITEM_TYPES: Record<string, VenueType> = {
	conferencePaper: "conference",
	preprint: "preprint",
	thesis: "other",
	report: "other",
	book: "other",
	bookSection: "other",
	webpage: "other",
};

/**
 * The extracted venue decides first, then Zotero's publication. The review
 * status breaks ties with the preprint server: an arXiv paper the extraction
 * calls a preprint stays one (a conference template is no acceptance), one it
 * marks as peer-reviewed is "unknown" (published, venue not named). Zotero's item type is the last resort: "journalArticle" counts
 * only with a publication that is no preprint server.
 */
export function venueType(v: VenueInput): VenueType {
	const fromVenue = typeOfText(v.venue ?? "");
	const fromPub = typeOfText(v.publication ?? "");
	const peer = /^peer[- ]?reviewed$/i.test((v.reviewStatus ?? "").trim());
	const t = fromVenue ?? fromPub;
	const onServer = [v.venue ?? "", v.publication ?? ""].some((x) => SERVER.test(x) || PREPRINT.test(x));
	if (/^preprint$/i.test((v.reviewStatus ?? "").trim()) && onServer && t !== "workshop") return "preprint";
	if (t === "preprint" && peer && !NOT_YET.test(v.venue ?? "")) return fromPub && fromPub !== "preprint" ? fromPub : "unknown";
	if (t) return t;
	const it = v.itemType ?? "";
	if (it === "journalArticle") return (v.publication ?? "").trim() ? "journal" : "unknown";
	return ITEM_TYPES[it] ?? "unknown";
}
