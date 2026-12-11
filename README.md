# TagFlow Research

Obsidian-Plugin zur Auswertung eines systematischen Mapping Reviews. Es liest die Extraktionsdaten (`extraction_all.json`) und die Papernotizen und beantwortet drei Fragen:

1. **Wo sind die Forschungslücken?** Heatmaps beliebiger Merkmalskombinationen und ein Cockpit der Lücken RG1–RG6.
2. **Wie hängen die Arbeiten zusammen?** Ähnlichkeitsgraph, Merkmalsnetz, Zitate, Cluster und Brücken.
3. **Wo liegt die eigene geplante Arbeit?** Nächste Nachbarn, Vergleichstabelle und die Kombinationen, die keine Arbeit abdeckt.

Version 2.0 ersetzt den Tag-Graphen aus 1.x vollständig. Die Plugin-ID `obsidian-tagflow-analytics` und die Befehls-ID `open-tagflow-graph` bleiben gleich.

## Ansicht

Befehl **TagFlow Research öffnen** (oder Symbol in der Seitenleiste). Links die Filter, in der Mitte die Reiter, rechts Paperliste und Detail. Filter und Auswahl gelten in allen Reitern.

| Bereich | Inhalt |
| --- | --- |
| Filter | Eine Facette je Dimension mit Live-Zählern (Werte mit 0 bleiben grau sichtbar). Klick schaltet **neutral → muss → darf nicht**, Rechtsklick direkt auf „darf nicht“. Innerhalb einer Facette ODER (bei **Gruppen** UND, umschaltbar), zwischen Facetten UND. Volltextsuche über Titel, Kernaussage und Belegzitate. Presets speichern. |
| Lücken | Eine Karte je Lücke aus der Konfiguration: Status offen / dünn / besetzt, Treffer, angrenzend besetzte Arbeiten, Paperlisten, **In Matrix zeigen**. |
| Matrix | Zeilen × Spalten aus allen Dimensionen und Gruppen, globaler Filter als dritte Bedingung. Leere Zellen schraffiert, dünne Zellen orange umrandet. Absolut oder Anteil an Zeile/Spalte, Summen, Sortierung, Export als Markdown (Zwischenablage) und CSV. Presets bilden die Tabellen 3.2 und 3.3 des Mapping Review nach. |
| Zusammenhänge | Graph der Paper: Ähnlichkeit (gewichtete Jaccard-Ähnlichkeit, k stärkste Kanten), Merkmalsnetz (Paper ↔ Werte einer Dimension), Zitate. Farbe = Thema oder Cluster, Form = D13, Umriss = gewählte Gruppe, Brücken markiert. **Bubbles**: benannte Hüllen um Paper mit demselben Wert einer Dimension (z. B. D4-Methode, Thema, Gruppe, Cluster, Zotero-Tags), mit Mindestgröße und Höchstzahl. |
| Nachbarn | Die k nächsten Arbeiten zum geplanten Paper oder zu einem beliebigen Paper, Vergleichstabelle ✓ / ◐ / ✗ und „Was kein Nachbar abdeckt“ (Paare und Tripel ohne gemeinsames Paper). |
| Lesen | Lesefortschritt aus dem Zotero-Plugin Reading List+ (gelesen / in Arbeit / offen / nicht lesen), gesamt und je Thema; „In Arbeit“, „Zuletzt gelesen“ und eine Rangliste **Als Nächstes lesen** (Ähnlichkeit zum Bezug, Rolle in den Lückenkarten, Zitate im Korpus), als Markdown-Checkliste kopierbar. Der Lesestatus ist außerdem Facette, Matrix-Dimension und Graph-Farbe. |
| Zeit | Gestapelte Balken je Monat, aufgeteilt nach einer Dimension; Tabelle der Werte, die gerade voll laufen. |

Klick auf ein Paper öffnet das Detail, Strg/Cmd-Klick (im Graphen auch Doppelklick) die Notiz.

## Daten

| Quelle | Standardpfad im Vault | Zugriff |
| --- | --- | --- |
| Extraktion | `Promotion/Projects/World Model Compression/Research/Systematic Literature Review/extraction_all.json` | nur lesen |
| Papernotizen (ZotFlow) | `Source/Mapping Review - LWM` | nur lesen (Frontmatter über den Metadaten-Cache) |
| Konfiguration | `tagflow-config.json` neben der Extraktion | lesen und schreiben, wird beim ersten Start angelegt |
| Zitate | `citations.json` neben der Extraktion | nur lesen, optional |

Alle Pfade sind unter **Einstellungen → TagFlow Research** änderbar. Das Plugin schreibt nie in die Extraktion, die ZotFlow-Notizen oder Zotero. Es schreibt nur die Konfiguration und, auf Knopfdruck, CSV-Exporte neben die Konfiguration. Änderungen an den Dateien werden erkannt und neu geladen.

Normalisierung: Alle Felder werden zu Listen. Werte `other: …` werden in Facetten und Matrix zu `other` zusammengefasst (im Detail vollständig). D9 wird auf die Ebenen-Codes A, B, C, D, D2, E abgebildet. Aus D6 und D14 entstehen die Facetten „Stärke berichtet“ und „Statistik berichtet“ (Wert nicht leer und nicht `none` / `not reported` / `not applicable`). Die Achsen kommen aus `extraction.axes`.

## Lesestatus (Reading List+)

Reading List+ speichert den Status im Zotero-Feld **Extra** als `Read_Status: <Status>` und `Read_Status_Date: <Datum>`. Das Plugin liest ihn aus dem Frontmatter der ZotFlow-Notiz, und zwar aus einem dieser Schlüssel:

- `read_status` / `read_status_date` (oder `Read_Status`, `readStatus`), oder
- `extra` (der ganze Extra-Text, die Zeilen werden darin gesucht).

Damit ZotFlow das Feld schreibt, braucht die Notizvorlage im Frontmatter eine zusätzliche Zeile, z. B.

```liquid
extra: {{ item.extra | json }}
```

Nach dem nächsten ZotFlow-Sync erscheint der Status. Welche Status als gelesen, in Arbeit oder nicht lesen gelten, steht in **Einstellungen → TagFlow Research → Lesestatus**; alle übrigen (New, To Read, Queued, kein Status) gelten als offen. Das Plugin schreibt den Status nie zurück.

## Konfiguration (`tagflow-config.json`)

```json
{
  "groups": {
    "weight_compression": { "label": "Gewichtskompression", "field": "D4", "in": ["PTQ", "QAT", "pruning"] },
    "shift_tested": { "label": "Verschiebung getestet", "field": "D7", "exists": true }
  },
  "gaps": [
    {
      "id": "RG2",
      "title": "RG2 Kompression × visuelle Verschiebung",
      "question": "…",
      "query": { "all": [{ "group": "weight_compression" }, { "group": "visual_shift" }, { "group": "x1" }] },
      "context_query": { "all": [{ "group": "compression" }, { "group": "x1" }] },
      "context_label": "andere Kompression × Shift (X1)",
      "thresholds": { "open": 0, "thin": 2 },
      "note": "…",
      "papers": [],
      "matrix": { "preset": "d4_x_d7" }
    }
  ],
  "planned_paper": { "label": "Geplantes Paper 1", "topic": "E1 Kompression und Hardware", "values": { "D4": ["PTQ"] } },
  "presets": { "…": { "label": "…", "filter": { "facets": {}, "modes": {}, "search": "" } } },
  "matrix_presets": [{ "id": "d4_x_d7", "label": "D4 × D7", "rows": { "field": "D4" }, "cols": { "field": "D7" } }],
  "similarity": { "weights": { "D1": 1, "D2": 1, "D3": 1, "D4": 2, "D5": 1, "D7": 1, "D9": 1, "D12": 0.5, "topic": 1 } }
}
```

Abfragesprache: `all` / `any` / `none` beliebig verschachtelt; Bedingungen `{ "field", "in" | "eq" | "not_in" | "exists" }` oder `{ "group" }`. Mehrere Operatoren in einer Bedingung gelten gemeinsam. `exists: true` heißt: mindestens ein Wert außer `none`, `not reported`, `not applicable`. Kurzformen: `D1`–`D16`, `D8a`, `D8b`, `D12` (Kategorien), `X1`, `X2`, `topic` (Code wie `E1` oder voller Name), `axes`, `review_status`, `source`, `year`. Bei `D9` gelten Codes (`A`, `D2`) und volle Werte. Lücken mit `"query": null` erscheinen als manuelle Karte mit der Liste aus `papers`.

Ungültige Einträge werden beim Laden gemeldet (Hinweise oben in der Ansicht) und übersprungen; die Datei selbst wird dabei nicht verändert.

## Zitationskanten (`scripts/build_citations.py`)

Das Plugin bleibt offline. Die Zitatdaten erzeugt ein Python-Skript (nur Standardbibliothek, Python ≥ 3.9):

```bash
# Stichprobe von 10 Arbeiten, Trefferquote prüfen
python3 scripts/build_citations.py --vault "/Pfad/zum/Obsidian Vault" --sample 10 --out /tmp/citations-sample.json

# vollständiger Lauf, schreibt citations.json neben extraction_all.json
python3 scripts/build_citations.py --vault "/Pfad/zum/Obsidian Vault"
```

Das Skript löst jede eingeschlossene Arbeit über die Semantic Scholar Graph API auf (DOI, arXiv-ID, sonst Titel) und nutzt OpenAlex (`referenced_works`) als Rückfall. Es behält nur Kanten zwischen zwei Arbeiten des Korpus (Abgleich über Semantic-Scholar-ID, DOI, arXiv-ID, notfalls normalisierten Titel). Antworten werden in `~/.cache/tagflow-citations` gecacht, Wiederholungen sind schnell.

- `S2_API_KEY`: optionaler Semantic-Scholar-Schlüssel. Ohne Schlüssel wartet das Skript gut 3 s zwischen Anfragen; ein voller Lauf dauert dann etwa 15–30 Minuten.
- `OPENALEX_MAILTO`: optionale Kontaktadresse für den „polite pool“ von OpenAlex.

Gesendet werden nur DOIs, arXiv-IDs und Titel der Arbeiten an api.semanticscholar.org und api.openalex.org. Ausgabe: `{ "generated", "edges": [{ "from", "to", "via" }], "unresolved", "in_corpus_citations", "hit_rate", … }`. Im Graphen: Modus **Zitate** oder **Zitate als Ebene**, Knotengröße **Zitate im Korpus**.

## Entwicklung

```bash
npm install
npm run dev      # esbuild im Watch-Modus
npm run build    # Typprüfung und Produktions-Build nach main.js
npm test         # vitest: Zahlen des Mapping Review, Analysen, DOM-Smoke-Test
```

Aufbau: `src/data` (Loader, Abfragesprache, Konfiguration, Filterzustand) und `src/analysis` (Matrix, Lücken, Ähnlichkeit, Kookkurrenz, Zeit) sind reine Funktionen ohne Obsidian-Import. `src/DataService.ts` verbindet sie mit dem Vault, `src/ui` enthält die Ansicht. Die Tests in `tests/` prüfen unter anderem jede Zelle der Tabellen 3.2 und 3.3 gegen `tests/fixtures`.

Manuelle Installation: `main.js`, `manifest.json` und `styles.css` nach `<Vault>/.obsidian/plugins/obsidian-tagflow-analytics/` kopieren (bzw. in den vorhandenen Plugin-Ordner), Obsidian neu laden und das Plugin unter **Einstellungen → Community-Plugins** aktivieren.

## Datenschutz

Keine Netzwerkzugriffe aus dem Plugin, keine Telemetrie. Netzwerkzugriffe macht nur das separat und manuell gestartete Skript `build_citations.py`.
