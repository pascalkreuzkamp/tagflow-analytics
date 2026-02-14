#Custom Obsidian Plugin

Hier ist der detaillierte Architektur- und Implementierungsplan für das Plugin, das wir vorläufig **"TagFlow Analytics"** nennen.

### 1\. Architektur-Entscheidung: Eigener View vs. Erweiterung

**Wichtiges Vorwort:** Es ist technisch nicht möglich, den *bestehenden* Core-Graph-View von Obsidian direkt zu "erweitern" (Injecting Code), da dieser Teil der geschlossenen Core-App ist und auf Canvas/WebGL basiert, ohne eine öffentliche API für das Rendering der Nodes.

**Die Lösung:** Wir bauen einen **Custom ItemView**. Das bedeutet, das Plugin erstellt eine komplett eigene Graph-Ansicht, die parallel zum Standard-Graphen existiert. Dies gibt uns 100% Kontrolle über Rendering, Physik, Farben und Filterung.

-----

### 2\. Requirements Specification (Anforderungsanalyse)

Basierend auf deinem Input definiere ich folgende Anforderungen:

#### 2.1 Funktionale Anforderungen (FR)

  * **Daten-Ingestion:** Parsen des gesamten Vaults über `app.metadataCache`. Extraktion von Nested Tags (z.B. `HW/gtx_2090` -\> Kategorie `HW`, Subtag `gtx_2090`) und Frontmatter-Metadaten (Autoren).
  * **Node-Typisierung:** Unterscheidung zwischen:
      * *File Nodes* (Die Paper selbst).
      * *Tag Nodes* (Optional: Tags als Knoten darstellen).
      * *Author Nodes* (Autoren aus Metadaten als Knoten).
  * **Visuelle Kodierung:**
      * **Farbe:** Dynamische Zuweisung von Farben basierend auf Top-Level Tag-Kategorien (HW vs. FR vs. TOL).
      * **Größe:** Node-Radius basierend auf *Degree Centrality* (Anzahl der Verbindungen) oder *PageRank*.
  * **Interaktive Filterung:**
      * Toggle für Tag-Kategorien (z.B. "Blende alles aus, was `TOL/` ist").
      * Toggle für Autoren-Nodes.
  * **Graph-Physik:** Force-Directed Layout (Abstoßung, Anziehung), um Cluster sichtbar zu machen.

#### 2.2 Nicht-funktionale Anforderungen (NFR)

  * **Performance:** Muss auch bei 1000+ Papern flüssig laufen (Nutzung von Canvas oder WebGL statt SVG für Rendering empfohlen).
  * **Persistenz:** Einstellungen (Farben, Filter) müssen gespeichert werden.

-----

### 3\. Tech Stack Empfehlung

Um die Brücke zur späteren 3D-Ansicht zu schlagen, empfehle ich folgende Libraries:

1.  **Graph Engine:** `d3-force` (für die Physik-Berechnung) + `PIXI.js` oder HTML5 Canvas (für 2D Rendering).
      * *Alternative für Zukunftssicherheit:* **`force-graph`** (2D) und später **`3d-force-graph`**. Diese Libraries basieren auf ThreeJS/WebGL, sind extrem performant und machen den Wechsel von 2D auf 3D trivial (fast identische API). **Ich empfehle diesen Weg.**
2.  **UI/Settings:** Obsidian Native API (`PluginSettingTab`).
3.  **Framework:** TypeScript (wie im Template).

-----

### 4\. Implementierungsplan (Roadmap)

Wir strukturieren das Projekt in 4 Work Packages (WP).

#### WP 1: Skeleton & Data Engine (Das Backend)

Wir nutzen das bereitgestellte Template.

  * **Ziel:** Einlesen der Datenstruktur in ein Graph-Format (Nodes & Links).
  * **Datei-Struktur Anpassung:**
      * `src/graph-engine.ts`: Logik zum Erstellen des Graphen.
      * `src/view.ts`: Der Container für die Anzeige.
  * **Logik:**
    1.  Iteriere über `this.app.vault.getMarkdownFiles()`.
    2.  Nutze `this.app.metadataCache.getFileCache(file)`.
    3.  Extrahiere Tags und Links.
    4.  Behandle Nested Tags: Splitte `HW/gtx_2090` am Slash `/`. `HW` wird die *Category*, `gtx_2090` das Label.

#### WP 2: Der Custom View & Rendering (Das Frontend)

  * **Ziel:** Anzeigen der Punkte im Fenster.
  * Erstelle eine Klasse `TagGraphView extends ItemView`.
  * Implementiere `force-graph` im `onOpen()` Container.
  * **Feature:** Mappe die im WP1 extrahierte *Category* auf ein Farbschema.

#### WP 3: Advanced Settings & Filter (Die Steuerung)

  * **Ziel:** Die "Umfangreichen Einstellungsmöglichkeiten".
  * Erweiterung der `SampleSettingTab` aus deinem `main.ts`.
  * **UI Elemente:**
      * Liste aller gefundenen Root-Tags (HW, FR, etc.) mit einem Color-Picker und einem "Hide/Show" Toggle.
      * Slider für "Node Size Multiplier".
      * Toggle: "Show Authors".

#### WP 4: Interaktivität (Deep Insights)

  * Hover-Effekte (Highlighten von Nachbarn).
  * Click-Event: Öffnet die Paper-Notiz.
  * Click auf Tag-Node: Filtert den Graphen auf diesen Tag.

-----

### 5\. Code-Struktur & Integration in das Template

Hier ist, wie wir die Dateien aus deinem Upload modifizieren müssen:

#### 5.1 `main.ts` Anpassung

Wir müssen den `ItemView` registrieren.

```typescript
// Importiere ItemView
import { Plugin, ItemView, WorkspaceLeaf } from 'obsidian';
import { TagGraphView, VIEW_TYPE_TAG_GRAPH } from './view'; // Neue Datei

export default class TagFlowPlugin extends Plugin {
    // ... Settings setup ...

    async onload() {
        // 1. Registriere den View
        this.registerView(
            VIEW_TYPE_TAG_GRAPH,
            (leaf) => new TagGraphView(leaf, this)
        );

        // 2. Button in der Ribbon Leiste (ersetzt das 'dice' icon aus dem sample)
        this.addRibbonIcon('graph', 'Open TagFlow Graph', () => {
            this.activateView();
        });

        // 3. Command für Command Palette
        this.addCommand({
            id: 'open-tagflow-graph',
            name: 'Open TagFlow Analytics Graph',
            callback: () => {
                this.activateView();
            }
        });
        
        // Settings Tab laden
        this.addSettingTab(new TagFlowSettingTab(this.app, this));
    }

    async activateView() {
        const { workspace } = this.app;
        let leaf: WorkspaceLeaf | null = null;
        const leaves = workspace.getLeavesOfType(VIEW_TYPE_TAG_GRAPH);

        if (leaves.length > 0) {
            leaf = leaves[0];
        } else {
            leaf = workspace.getLeaf('tab');
            await leaf.setViewState({ type: VIEW_TYPE_TAG_GRAPH, active: true });
        }
        workspace.revealLeaf(leaf!);
    }
}
```

#### 5.2 Neue Datei: `view.ts` (Das Herzstück)

Dies ist der Entwurf für die Logik, um die Tags farblich zu trennen.

```typescript
import { ItemView, WorkspaceLeaf } from 'obsidian';
import ForceGraph from 'force-graph'; // npm install force-graph

export const VIEW_TYPE_TAG_GRAPH = 'tagflow-graph-view';

export class TagGraphView extends ItemView {
    plugin: any; // Type your plugin properly
    graphData: any = { nodes: [], links: [] };

    constructor(leaf: WorkspaceLeaf, plugin: any) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType() { return VIEW_TYPE_TAG_GRAPH; }
    getDisplayText() { return 'TagFlow Analytics'; }

    async onOpen() {
        const container = this.containerEl.children[1];
        container.empty();
        container.addClass('tagflow-graph-container');

        // 1. Daten aufbereiten
        this.refreshData();

        // 2. Graph initialisieren
        const Graph = ForceGraph()
            (container as HTMLElement)
            .graphData(this.graphData)
            .nodeId('id')
            .nodeLabel('name')
            .nodeAutoColorBy('group') // Hier greift die Tag-Logik!
            .nodeVal('val') // Größe basierend auf Connections
            .onNodeClick(node => {
                // Öffne die Notiz in Obsidian
                this.app.workspace.openLinkText(node.id, "", true);
            });
            
        // 3. Einstellungen anwenden (Farben etc.)
        this.applySettings(Graph);
    }

    refreshData() {
        const files = this.app.vault.getMarkdownFiles();
        const nodes: any[] = [];
        const links: any[] = [];
        
        // Mapping für Gruppen (HW, FR, etc.)
        files.forEach(file => {
            const cache = this.app.metadataCache.getFileCache(file);
            const tags = cache?.tags || [];
            
            // Bestimme Hauptkategorie (z.B. "HW" aus "#HW/gtx_2090")
            let group = 'Uncategorized';
            tags.forEach(t => {
                const parts = t.tag.replace('#', '').split('/');
                if (parts.length > 0) group = parts[0]; 
            });

            // Filterung Checken
            if (this.plugin.settings.hiddenCategories.includes(group)) return;

            nodes.push({
                id: file.path,
                name: file.basename,
                group: group, // Dies bestimmt die Farbe
                val: 1 // Default Größe, später berechnen wir Centrality
            });

            // Links generieren... (hier kommt Logik für Authors & References)
        });

        this.graphData = { nodes, links };
    }
    
    applySettings(GraphInstance: any) {
        // Hier Custom Colors injecten
    }
}
```

#### 5.3 `package.json` Anpassung

Du musst Dependencies hinzufügen, die im bereitgestellten File nicht vorhanden sind.

```json
"dependencies": {
    "force-graph": "^1.43.0",
    "d3-force": "^3.0.0" 
}
```

### 6\. Nächste Schritte

1.  **Environment Setup:** Führe `npm install force-graph` in deinem Plugin-Ordner aus.
2.  **Manifest Update:** Ändere die ID in `manifest.json` auf `obsidian-tagflow-analytics`.
3.  **Implementierung WP1:** Kopiere den `main.ts` Code und erstelle die `view.ts`.

Da du Nested Tags verwendest (`HW/gtx_2090`), ist der Schlüssel zum Erfolg die Regex-Extraktion des Präfixes vor dem ersten Slash. Darauf bauen wir das gesamte Farbschema auf.

Soll ich dir den Code für den "Data Processor" (der den Vault scannt und die Nested Tags sauber in Gruppen zerlegt) vorschreiben?