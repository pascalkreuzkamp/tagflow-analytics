# TagFlow Research

An Obsidian plugin for systematic literature and mapping reviews. Papers come from Zotero through the ZotFlow plugin, the review's coding scheme lives in a project note, and TagFlow answers three questions about the corpus:

1. **Where are the research gaps?** Heatmaps of any two dimensions and one card per research gap, with live status (open, thin, covered).
2. **How do the papers relate?** Similarity graph, feature network, citation graph, clusters and bridges, and snowballing candidates from the reference lists.
3. **Where does my own planned paper sit?** Nearest neighbours, a comparison table, and the combinations no paper covers.

TagFlow reads only what ZotFlow writes into the vault. It never edits paper notes. Changes to extraction data go to Zotero (opt-in) and come back through ZotFlow.

## Setup

1. Install and set up ZotFlow so that every paper of the review has a note in one folder. In the note template, add these two frontmatter lines:

   ```liquid
   extra: {{ item.extra | json }}
   collections: {{ item.itemPaths | json }}
   ```

2. Create a project note, for example `Projekte/My Review/My Review.md` (see [Project note](#project-note)).
3. In **Settings → TagFlow Research**, set **Project note** and **Paper notes folder**.
4. Run **Open TagFlow Research** from the command palette, or select the ribbon icon.

## The research view

The filter panel opens on the left, the analysis tabs in the middle and the paper view on the right. The filter and the selection apply in every tab.

| Area | What it does |
| --- | --- |
| Filter | One facet per dimension with live counts. Selecting a value cycles **neutral → must → must not**; right-click sets **must not** directly. Values of one facet combine with OR (groups with AND, switchable); facets combine with AND. Full-text search over title, key finding and evidence quotes. Saved filter presets. |
| Gaps | One card per gap from the project note: status, hits, adjacent covered papers, paper lists, **Show in matrix**, **Copy code block**. |
| Matrix | Rows × columns from any dimension or group, under the global filter. Empty cells are hatched, thin cells outlined. Absolute values or row and column shares, totals, sorting. **Copy Markdown**, **Save CSV**, **Copy code block**. |
| Graph | Similarity graph (weighted Jaccard, k strongest edges), feature network (papers ↔ values of a dimension) or citation graph. Colour by topic, cluster or reading status; named bubbles around papers that share a value. **Save image** writes a PNG to the export folder. |
| Neighbors | The k nearest papers to the planned paper or to any paper, comparison table ✓ / ◐ / ✗, and the value pairs and triples no neighbour covers. |
| Citations | Fetch reference lists and citing works, see snowballing candidates (cited by the corpus, or citing it), add a candidate to Zotero or ignore it. |
| Reading | Reading progress from Reading List+ overall and per topic, and a **Read next** ranking. |
| Timeline | Stacked bars per month or year, split by a dimension, and the values that are filling up right now. |
| Schema | Edit fields, values, aliases and the planned paper; check every extraction against the schema; copy prompts. |

**Saved views:** the bookmark button right of the tabs saves the active tab with its settings (graph mode, bubbles, layout, matrix axes, timeline split …), the filter and the selection under a name. Pick the name from **Views …** to jump straight back. Saving under an existing name updates that view. Views are stored in the `tagflow-presets` block of the project note, next to the filter presets.

The paper view shows the title card, metadata, the extracted data (editable), the Zotero annotations, the screening note and the citations of the selected paper. It also follows the ZotFlow note you open.

Select a paper to show it in the paper view. Ctrl/Cmd-select (in the graph also double-click) opens its note.

## Project note

A Markdown note with frontmatter and fenced YAML blocks. Text outside the blocks is yours: the schema editor rewrites only the blocks.

```yaml
---
tagflow-project: true
name: My Review
library: user:1234567            # or group:7654321
collection: My Review/Corpus     # papers of the corpus
subcollections-as: topic         # subcollections become the topic dimension
inbox: My Review/Snowballing     # where "Add paper" puts new papers
context:                         # shown greyed out, outside all analyses
  Reviews: My Review/Surveys
  Foundations:
    - My Review/Foundations
    - Reading list/Foundations
collection-keys:                 # maintained by TagFlow: Zotero key of each path above
  My Review/Corpus: ABCD2345
schema-version: 1
---
```

Collections are named by path, because that is what ZotFlow writes into the notes. With network access on, TagFlow looks up the Zotero key of each path once and keeps it in `collection-keys`. If you later rename or move a collection in Zotero, TagFlow finds the new path by its key, updates the project note and says so. Without network access, change the paths by hand.

Blocks, each as ` ```yaml tagflow-<name> `:

| Block | Content |
| --- | --- |
| `tagflow-fields` | Per field: `short`, `label`, `type` (`single`, `multi`, `text`, `number`, `object`), `values`, `null`, `keys`, `codes`, `aliases` (old value → new value), `prompt`, `evidence`, `facet`, `matrix`, `role`, `since`. |
| `tagflow-criteria` | Inclusion and exclusion criteria for the screening prompt. |
| `tagflow-groups` | Named conditions, e.g. `weight_compression: {field: D4, in: [PTQ, QAT, pruning]}`. |
| `tagflow-gaps` | Research gaps: `id`, `title`, `question`, `query`, `context_query`, `thresholds`, `papers`, `matrix`. |
| `tagflow-planned` | Profile of the planned paper. |
| `tagflow-presets` | Filter presets and saved views (with `tab` and `view`). |
| `tagflow-matrix` | Matrix presets: `id`, `label`, `rows`, `cols`, optional `filter`. |
| `tagflow-weights` | Weights of the similarity per field. |

**Query language** (groups, gaps, code blocks): `all` / `any` / `none`, nested freely. A condition is `{field, in | eq | not_in | exists}` or `{group}`. `exists: true` means at least one value other than `none`, `not reported` or `not applicable`. Fields can be written as id or short code (`D8a`, `topic`).

### Extraction data

Each paper's extraction is a child note in Zotero titled **TagFlow · \<project\>** with one YAML block (`project`, `schema_version`, `included`, `values`, `text`, `evidence`). ZotFlow brings it into the paper note; TagFlow reads it from there. To create these notes:
- **Edit** in the paper view, or
- paste an LLM answer to the extraction prompt, or
- run **Push extractions to Zotero** for a batch, with a dry run first.

### Venue type

Every paper gets a **Venue type**: journal, conference, workshop, preprint, other or unknown. TagFlow derives it from the extracted venue, then from Zotero's publication and item type. "Submitted to …" and "under review" count as preprint. For an arXiv paper the extracted review status decides: a preprint stays a preprint, a peer-reviewed paper whose venue is not named is "unknown". Venue type is a facet, a matrix dimension and a code-block column and filter (`filter: {venue type: [journal, conference]}`).

### AI style screening

A paper can carry an estimate of how much its prose resembles LLM-written text, produced by an external script and stored as `ai_screening` in its extraction note (score 0–1, level `low`/`medium`/`high`, corpus percentile, sub-signals and matched markers). **Add AI screening to extraction notes** reads a JSON file from the vault, either the script output (`{"KEY": {"score": …, "level": …}}`) or an extraction file with `papers[].ai_style_signals`, shows how many notes change and writes only that section. Then:
- the paper view shows score, level and percentile, with the signals behind them;
- **AI style** is a facet in the filter panel and a matrix dimension;
- the graph can colour nodes by level and size them by score;
- code blocks take `columns: [ai]` and `sort: ai` (highest score first).

## Embedding views in notes

A `tagflow` code block shows a live view of the active project in any note and updates when the data changes:

````markdown
```tagflow
view: matrix              # matrix | gaps | papers | timeline | neighbors
preset: topic_x_features  # or rows: topic / cols: D4
filter:
  topic: [E1, "!R2"]      # value, code or label; "!" excludes
```
````

| Key | Meaning |
| --- | --- |
| `view` | `matrix`, `gaps`, `papers` (table with links to the notes), `timeline` (chart with table), `neighbors` (nearest papers with ✓ / ◐ / ✗ per profile field) |
| `filter`, `where`, `group`, `search` | Which papers. `where` takes the query language. |
| `gap` | Gaps view: only these gaps. Papers view: the hits of these gaps. |
| `base` | `included` (default) or `all` (also excluded and context papers, if loaded) |
| `preset`, `rows`, `cols`, `mode`, `sort`, `hide-empty` | Matrix |
| `columns`, `sort`, `limit` | Papers: columns such as `year`, `topic`, `authors`, `venue`, `ai`, any field; `sort`: `year`, `title`, `author`, `key`, `ai` |
| `list` | Gaps: list the papers under the table |
| `by`, `grain`, `from`, `max-series` | Timeline |
| `reference`, `k` | Neighbors: `planned` (default) or the Zotero key of a paper; how many papers (default 15). The filter keys narrow the candidates. |
| `project`, `caption` | Show the block only for this project; a title line |

You don't have to write blocks by hand: **Copy code block** in the Gaps, Matrix, Timeline and Neighbors tabs copies one with the current settings and global filter.

**Static export:** **Export project overview to Markdown** (command, or **Export** in the project bar) writes `Overview.md` (gaps with hits, every matrix preset, timeline), `Papers.md` and `Timeline by topic.svg` to `Export/` next to the project note. Each export overwrites these files.

## Commands

| Command | |
| --- | --- |
| Open TagFlow Research | Opens the research view and both side panels. |
| Reload data | Reads notes, project note and citations again (normally automatic). |
| Add paper to Zotero by DOI | DOI, arXiv id or Semantic Scholar link → new item in the project's `inbox` collection. |
| Push extractions to Zotero | Batch import of extraction blocks, with dry run. |
| Add AI screening to extraction notes | Writes AI style scores from a JSON file into the extraction notes, with dry run. |
| Export project overview to Markdown | Static export, see above. |

## Reading status (Reading List+)

Reading List+ stores the status in the Zotero **Extra** field as `Read_Status: <status>`. TagFlow reads it from the `extra` frontmatter key (or `read_status`). Which statuses count as read, in progress or skipped is set in **Settings → TagFlow Research → Reading status**. TagFlow never writes the status back.

## Privacy and network access

- **Offline by default.** Without **Allow network access** (**Settings → TagFlow Research → Zotero and network**), TagFlow makes no network requests. There is no telemetry.
- **With network access**, TagFlow connects when you start an action, and in one case on its own: it reads the collection list of your library when a collection path of the project has no known key yet, or no ZotFlow note is in it (renamed collection). That happens at most once per case and session.

  | Service | When | What is sent |
  | --- | --- | --- |
  | Zotero Web API (`api.zotero.org`) | Saving an extraction, **Push extractions**, **Add AI screening**, **Add paper** | Your API key, the extraction note contents, Zotero keys, the new item's metadata and collection names |
  | Zotero Web API (`api.zotero.org`) | Loading a project whose collection keys are unknown or whose collection was not found (read only) | Your API key; the response is the list of collection names and keys |
  | Semantic Scholar (`api.semanticscholar.org`) | **Fetch** in the Citations tab, **Add paper** | DOIs, arXiv ids and titles of the papers |
  | OpenAlex (`api.openalex.org`) | **Fetch**, for papers without a reference list on Semantic Scholar | DOIs, titles and OpenAlex ids |

- **Keys:** the Zotero, Semantic Scholar and OpenAlex API keys are stored unencrypted in `.obsidian/plugins/tagflow-analytics/data.json` in your vault. Don't sync or share that file if others must not see the keys.
- **Writes in the vault:** the project note (schema editor, presets), `citations.json` in the project folder, and files in the project's `Export/` folder. TagFlow never writes to ZotFlow notes or the legacy extraction file. It writes to Zotero only through the actions above; before an edit it checks the version so changes made in Zotero meanwhile are not overwritten.
- After a Zotero write, TagFlow asks ZotFlow to sync, if ZotFlow is installed.

## Development

```bash
npm install
npm run dev      # esbuild in watch mode
npm run build    # type check and production build to main.js
npm test         # vitest: numbers of the mapping review, analyses, DOM tests
npx eslint src main.ts
```

`src/data`, `src/analysis`, `src/citations` and `src/report` are pure functions without Obsidian imports. `src/DataService.ts` connects them with the vault and the network, and `src/ui` holds the views. The tests check every cell of tables 3.2 and 3.3 of the LWM mapping review against `tests/fixtures`.

Manual installation: copy `main.js`, `manifest.json` and `styles.css` to `<Vault>/.obsidian/plugins/tagflow-analytics/`, reload Obsidian and enable the plugin in **Settings → Community plugins**.
