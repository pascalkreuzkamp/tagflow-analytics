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
 * Order of evidence:
 * 1. "submitted to" / "under review" in the extracted venue: preprint.
 * 2. A journal, conference, workshop or other venue the extraction names.
 *    An arXiv venue of a paper the extraction calls a preprint counts as
 *    preprint here (a conference template in the PDF is no acceptance).
 * 3. The same from Zotero's publication; then Zotero's item type
 *    "conferencePaper". Zotero often knows the published version while the
 *    extraction read the arXiv PDF, so this beats a preprint hint.
 * 4. A preprint hint: preprint, or "unknown" if the extraction says
 *    peer-reviewed (published, venue not named).
 * 5. "journalArticle" with a publication that is no preprint server: journal.
 */
export function venueType(v: VenueInput): VenueType {
	const venue = v.venue ?? "";
	const pub = v.publication ?? "";
	const review = (v.reviewStatus ?? "").trim().toLowerCase();
	if (NOT_YET.test(venue)) return "preprint";
	const onServer = (x: string) => SERVER.test(x) || PREPRINT.test(x);
	let fromVenue = typeOfText(venue);
	if (review === "preprint" && onServer(venue) && fromVenue !== "workshop") fromVenue = "preprint";
	const fromPub = typeOfText(pub);
	const published = (t: VenueType | null) => t !== null && t !== "preprint";
	if (published(fromVenue)) return fromVenue as VenueType;
	if (published(fromPub)) return fromPub as VenueType;
	if (v.itemType === "conferencePaper") return "conference";
	if (fromVenue === "preprint" || fromPub === "preprint") return /^peer[- ]?reviewed$/.test(review) ? "unknown" : "preprint";
	if (v.itemType === "journalArticle") return pub.trim() ? "journal" : "unknown";
	return ITEM_TYPES[v.itemType ?? ""] ?? "unknown";
}
