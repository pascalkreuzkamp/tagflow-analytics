# TagFlow Analytics

An [Obsidian](https://obsidian.md) plugin that draws an interactive, force-directed graph of the tags in your vault. I wrote it to explore my collection of research paper notes, so it understands paper metadata such as authors, relevance and contribution type.

## Features

**Interactive graph.** The layout uses [force-graph](https://github.com/vasturiano/force-graph). You can pan, zoom and drag nodes. Clicking a node opens the note, and hovering over a paper shows the Obsidian page preview.

**Nested tags.** Hierarchical tags like `DOM/Machine_Learning` or `CON/Transformer` become nodes. A list of allowed prefixes decides which tags appear. Tags listed under `primary_tags` in the frontmatter get a golden ring and pull their papers closer. Secondary and orphan tags can be hidden.

**Paper metadata.** The plugin reads these frontmatter fields:

| Field | Used for |
| --- | --- |
| `tags` | Tag nodes (inline tags work too) |
| `primary_tags` | Highlighted tags with stronger links |
| `authors` or `author` | Author nodes linked to their papers |
| `relevance` | Node size and the minimum relevance filter (1 to 10) |
| `contribution_type` | Node shape |
| `research_domains` | Color grouping by domain |
| `positioning` | Shown in the tooltip |

German field names (`relevanz`, `beitragstyp`, `forschungsgebiete`, `positionierung`) and values (`empirisch`, `theoretisch`) are accepted as well, because my own notes use them.

**Shapes by contribution type.** Empirical papers are circles, theoretical ones triangles, surveys diamonds, benchmarks squares and tools or frameworks hexagons.

**Control panel.** An overlay in the top right corner of the graph has sections for filters (search, tags, authors, orphans, folder, categories), display (node size, link width, arrows) and forces (center, repulsion, link strength and distance), plus a legend.

**Link forces by type.** Links are not all equal. Domain tags pull hardest, then primary tags, then wikilinks and authors, and other entity tags only loosely:

| Link type | Strength | Distance |
| --- | --- | --- |
| Domain tag (`DOM/`) | 1.0 | 30 |
| Primary tag | 0.7 | 60 |
| Wikilink | 0.5 | 80 |
| Author | 0.5 | 80 |
| Other tag | 0.2 | 120 |

**Colors.** Nodes can be colored by research domain, by the first segment of the tag, or by contribution type.

## Installation

The plugin is not in the community plugin list. To install it manually:

1. Copy `main.js`, `styles.css` and `manifest.json` into `<vault>/.obsidian/plugins/tagflow-analytics/`.
2. Restart Obsidian and enable the plugin under Settings, Community plugins.

To build from source:

```bash
npm install
npm run build
```

`npm run dev` rebuilds on every change.

## Usage

Open the graph with the ribbon icon or the command "Open TagFlow Analytics Graph". A paper note might look like this:

```yaml
---
type: paper
tags:
  - DOM/Machine_Learning
  - CON/Transformer
  - MET/Benchmark
primary_tags:
  - Transformer
authors:
  - Jane Doe
  - John Smith
relevance: 8
contribution_type: empirical
research_domains:
  - Natural Language Processing
positioning: "Extends prior work on attention mechanisms"
---
```

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| Folder filter | `Paper Collection` | Only scan files in this folder |
| Allowed tag prefixes | `DOM/, CON/, MET/, HW/, ARC/, FRA/, TOL/` | Tags with other prefixes are ignored |
| Node size | `1.0` | Multiplier for the node radius |
| Show authors | on | Show author nodes |
| Size by relevance | on | Scale papers by relevance |
| Minimum relevance | `1` | Hide papers below this score |
| Color by | domain | Domain, tag prefix or contribution type |
| Hidden categories | empty | Groups to hide |
| Hidden contribution types | empty | Contribution types to hide |

## License

MIT, see [LICENSE](LICENSE). The project started from the [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin).
