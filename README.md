# TagFlow Analytics

An [Obsidian](https://obsidian.md) plugin that renders an interactive, force-directed **tag graph** for your vault — specifically designed for managing and exploring academic paper collections.

![Obsidian Plugin](https://img.shields.io/badge/Obsidian-Plugin-7C3AED)
![Version](https://img.shields.io/badge/version-1.0.0-blue)

---

## ✨ Features

### 🔗 Interactive Force Graph
- Force-directed layout powered by [force-graph](https://github.com/vasturiano/force-graph) (D3-based)
- Fully interactive: **pan, zoom, drag** nodes in real time
- Click on any node to open the corresponding file in Obsidian
- Hover preview: hovering over a paper node shows Obsidian's native page preview

### 🏷️ Tag & Taxonomy Visualization
- Visualizes **nested/hierarchical tags** (e.g. `DOM/Machine_Learning`, `CON/Transformer`)
- Configurable tag prefixes to filter which tags appear in the graph
- **Primary Tags** (from frontmatter `primary_tags`) get a golden ring border and stronger link forces
- Toggle to show **only primary tags** and hide secondary ones
- Orphan tags (not connected to any file) can be toggled on/off

### 📄 Paper Metadata Integration
Reads YAML frontmatter from your paper notes:

| Field | Description |
|-------|-------------|
| `tags` | Inline and frontmatter tags |
| `primary_tags` | Tags marked as primary (highlighted in the graph) |
| `authors` / `author` | Author nodes linked to papers |
| `relevanz` / `relevance` | Relevance score (1–10) for sizing & filtering |
| `beitragstyp` / `contribution_type` | Determines the node shape |
| `forschungsgebiete` / `research_domains` | Used for domain-based color grouping |
| `positionierung` / `positioning` | Shown in the tooltip |

### 🔷 Contribution Type Shapes
Paper nodes use distinct shapes based on their contribution type:

| Shape | Type |
|-------|------|
| ● Circle | Empirical |
| △ Triangle | Theoretical |
| ◇ Diamond | Survey |
| □ Square | Benchmark |
| ⬡ Hexagon | Tool / Framework |

### ⚙️ In-Graph Settings Overlay
A fully interactive overlay panel with collapsible sections, directly inside the graph view:

- **Filter**: Search files, toggle tags/authors/orphans, folder filter, category checkboxes
- **Display**: Node size, link width, text zoom threshold, directional arrows
- **Forces**: Center force, repulsion, link strength, link distance
- **Legend**: Shape–type mapping reference

### 🎨 Differential Link Forces
Links have type-dependent strength and distance:

| Link Type | Strength | Distance |
|-----------|----------|----------|
| Domain (`DOM/`) | Strong (1.0) | Close (30) |
| Primary Tag | Medium (0.7) | Medium (60) |
| Wikilink | Medium (0.5) | Medium (80) |
| Author | Medium (0.5) | Medium (80) |
| Entity Tag | Weak (0.2) | Far (120) |

### 🌈 Color Grouping
Color nodes by one of three strategies:
- **Domain** — based on `forschungsgebiete` or `DOM/` tags
- **Prefix** — based on the first segment of the tag path
- **Type** — based on contribution type

---

## 📦 Installation

### Manual
1. Download `main.js`, `styles.css`, and `manifest.json` from the latest release
2. Create a folder `tagflow-analytics` in your vault's `.obsidian/plugins/` directory
3. Copy the files into that folder
4. Restart Obsidian and enable the plugin under *Settings → Community Plugins*

### From Source
```bash
git clone https://github.com/YOUR_USERNAME/tagflow-analytics.git
cd tagflow-analytics
npm install
npm run build
```
Copy the built files (`main.js`, `styles.css`, `manifest.json`) into your vault's `.obsidian/plugins/tagflow-analytics/` directory.

---

## 🚀 Usage

1. Open the graph via the **ribbon icon** (git-merge icon) or the command palette: `Open TagFlow Analytics Graph`
2. Use the **settings overlay** (top-right corner) to adjust filters, display, and forces
3. **Click** on a node to open the file — **hover** over paper nodes to preview them

### Example Frontmatter
```yaml
---
type: paper
tags:
  - DOM/Machine_Learning
  - CON/Transformer
  - MET/Benchmark
primary_tags:
  - Transformer
  - Benchmark
authors:
  - Jane Doe
  - John Smith
relevanz: 8
beitragstyp: empirisch
forschungsgebiete:
  - Natural Language Processing
positionierung: "Extends prior work on attention mechanisms"
---
```

---

## ⚙️ Plugin Settings

Configurable under *Settings → TagFlow Analytics*:

| Setting | Description | Default |
|---------|-------------|---------|
| Folder Filter | Only scan files in this folder | `Paper Collection` |
| Allowed Tag Prefixes | Comma-separated list of tag prefixes | `DOM/, CON/, MET/, HW/, ARC/, FRA/, TOL/` |
| Node Size | Multiplier for node radius | `1.0` |
| Show Authors | Toggle author nodes | `true` |
| Size by Relevance | Scale paper nodes by their relevance score | `true` |
| Min Relevance | Hide papers below this score | `1` |
| Color By | Color grouping strategy | `domain` |
| Hidden Categories | Comma-separated list of hidden groups | — |
| Hidden Contrib Types | Comma-separated list of hidden contribution types | — |

---

## 🛠️ Development

```bash
npm install        # Install dependencies
npm run dev        # Start compilation in watch mode
npm run build      # Build for production
```

---

## 📄 License

[MIT](LICENSE)

---

## 🙏 Acknowledgments

Built on the [Obsidian Sample Plugin](https://github.com/obsidianmd/obsidian-sample-plugin) template and powered by [force-graph](https://github.com/vasturiano/force-graph).
