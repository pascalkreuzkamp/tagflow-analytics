# TagFlow Research 3.0: Projekte über Zotero und ZotFlow

Stand: 14.12.2026 · Branch `generic-projects` (auf `research-tool`)

## Grundsatz

Zotero ist die einzige Quelle der Wahrheit. ZotFlow bringt die Daten ins Vault, TagFlow liest nur ZotFlow-Notizen und eine Projektnotiz je Projekt. Änderungen an Paperdaten gehen über die Zotero Web API zurück nach Zotero, nie durch direktes Schreiben in ZotFlow-Notizen.

```
Zotero (Gruppe "Mapping Review - LWM")
  Sammlung 06_Lesesammlung/03 Korpus nach Thema   ← Projekt
    Item ─┬─ Kind-Notiz „TagFlow · LWM - Mapping Review“ (YAML-Block)
          ├─ Kind-Notizen Screening
          ├─ Annotationen im PDF
          └─ Extra: Read_Status (Reading List+)
      │ ZotFlow-Sync (Vorlage mit extra + collections)
      ▼
Obsidian: Source/<Bibliothek>/@<citekey>.md   (gesperrt, nur lesen)
      │
      ▼
TagFlow  ── liest ──  Projekte/<Projekt>/<Projekt>.md   (Schema, Lücken, Presets)
         ── schreibt ─ Projekte/<Projekt>/citations.json, Export/
         ── schreibt ─ Zotero Web API (Opt-in): Extraktionsnotiz, Sammlung
```

## Entscheidungen (aus der Diskussion vom 14.12.2026)

| # | Entscheidung |
| --- | --- |
| Q1 | Extraktion je Paper als Kind-Notiz „TagFlow · \<Projekt\>“ mit YAML-Block; `topic/` und `axis/` zusätzlich als Tags. |
| Q2 | Projekt = Zotero-Sammlung (mit Bibliothek). |
| Q3 | Kein LLM-Aufruf aus dem Plugin; Prompts zum Kopieren. |
| Q4 | Export: Live-Codeblock ```` ```tagflow ```` und statischer Export (Markdown-Tabellen, SVG) nach `Projekte/<Projekt>/Export/`. |
| Q5 | Ein aktives Projekt, umschaltbar. |
| Q6 | Projektkonfiguration als Markdown-Notiz im Vault mit YAML-Blöcken. |
| Q7 | Untersammlungen der Projektsammlung werden zu einer Dimension (hier: Thema). |
| Q8 | Neue Extraktionen einzeln über ZotFlow oder Zotero; Stapel und Übernahme per Import mit Probelauf. |
| Q10/Q11 | Schema als YAML; Schema-Editor im Plugin für Felder, Lücken, geplantes Paper, Gewichte. Presets und Gruppen aus der Ansicht. |
| Q12 | Umbenennen über Aliase beim Lesen; Aufräumen der Notizen optional. |
| Q13 | Prompts aus dem Schema: Screening, Extraktion, Nachtrag, Schema-Entwurf (Q14). Ausgabe exakt der YAML-Block, Belegpflicht, `schema_version`. |
| Q15 | Native Obsidian-Bereiche: Filter links, Auswertung Mitte, Paperansicht rechts. |
| Q16 | Paperansicht: Titelkarte, Kopf, extrahierte Daten (bearbeitbar), Markierungen (Sprung in ZotFlow-Reader), Screening, Zitate. Folgt Auswahl und aktiver ZotFlow-Notiz. |
| Q17 | Schreiben über Zotero Web API mit eigenem Schlüssel (Opt-in), Versionsprüfung, danach ZotFlow-Sync anstoßen. |
| Q18 | Kein Deckblatt-Bild, sondern Titelkarte. |
| Q19–Q21 | Zitate: im Korpus beide Richtungen, volle Literaturliste mit Abgleich, Ansicht Snowballing-Kandidaten mit „per DOI zur Sammlung“. Das Plugin holt Zitate selbst (Opt-in, inkrementell, optional S2-Schlüssel); Skript entfällt. Speicher: `Projekte/<Projekt>/citations.json`. |
| Q22 | Übernahme LWM: erst 3 Paper, dann Probelauf, dann alle; Projektnotiz aus `fields.ts` + `tagflow-config.json`; alte Dateien bleiben als Archiv. Tests reproduzieren weiter Abschnitt 7 und Tabellen 3.2/3.3. |
| Q23 | ID `tagflow-analytics`, Name TagFlow Research, Version 3.0.0. |

## Formate

### Extraktionsnotiz (Kind-Notiz in Zotero, nach ZotFlow Markdown)

````markdown
**TagFlow · LWM - Mapping Review**

```yaml
project: LWM - Mapping Review
schema_version: 1
extracted: 2026-11-20
included: true
values:
  D4: [PTQ]
  D7: [success rate, planning cost]
  ...
text:
  key_finding: "…"
evidence:
  D4: "We apply W4A4 post-training quantization …"
```
````

### Projektnotiz `Projekte/<Projekt>/<Projekt>.md`

Frontmatter: `tagflow-project: true`, `library`, `collection`, `subcollections_as`, `schema_version`. Abschnitte mit je einem YAML-Block: `fields`, `gaps`, `planned_paper`, `groups`, `presets`, `matrix_presets`, `weights`, `criteria` (Ein-/Ausschluss für den Screening-Prompt). Prosa daneben ist erlaubt und bleibt beim Speichern erhalten.

### Felddefinition (Block `tagflow-fields`)

Je Feld: `short`, `label`, `type` (`single`, `multi`, `text`, `number`, `object`), `values` (Liste oder Map Wert → Beschreibung), `null`, `keys` (bei `object`), `codes`, `aliases` (alter Wert → neuer Wert), `prompt` (Frage im Extraktions-Prompt), `evidence` (Beleg verlangen), `ask` (im Prompt abfragen, Standard `true`), `facet` (`true` oben im Filter, `more` unter „Weitere Felder“, `false` kein Filter), `matrix`, `role`, `since` (Schema-Version der letzten Änderung von Typ, Werten oder Schlüsseln; Paper mit älterer `schema_version` bekommen einen Nachtrag-Prompt).

Kriterien (Block `tagflow-criteria`): `include` (Liste „IC1: …“), `exclude` (Map Code → Text), `rules` (Map Code → Text).

### ZotFlow-Vorlage

Frontmatter zusätzlich `extra` (schon eingerichtet) und `collections: {{ item.itemPaths | json }}`.

## Meilensteine

| M | Inhalt | Nachweis |
| --- | --- | --- |
| M1 | Projektmodell: Schema aus der Projektnotiz statt `fields.ts`; Generator Projektnotiz aus heutigem Stand; Extraktion aus YAML-Notizen | Tests reproduzieren Abschnitt 7 und Tabellen 3.2/3.3 aus generierten Notizen |
| M2 | Leser für ZotFlow-Notizen: Extraktionsblock, Annotationen, Screening, Sammlungen, Lesestatus | Tests mit echten Notiz-Fixtures |
| M3 | Import-Skript Zotero Web API (Probelauf, 3 Paper, dann alle) + ZotFlow-Vorlage um `collections` | Rundreise Markdown ↔ HTML geprüft; 226 Notizen in Zotero |
| M4 | Oberfläche in native Bereiche: Filteransicht, Auswertung, Paperansicht; Projektauswahl | UI-Tests |
| M5 | Paperansicht komplett, Bearbeiten über Web API mit Versionsprüfung | UI-Tests, Schreibtest an 1 Paper |
| M6 | Schema-Editor, Prompts, Validierung | Tests für Prompt-Erzeugung und Validierung |
| M7 | Zitate im Plugin, Snowballing-Kandidaten, Paper per DOI hinzufügen | Tests mit Fixture-Antworten |
| M8 | Export: Codeblock `tagflow`, statischer Export | Tests |
| M9 | README, Datenschutzabschnitt, Skript entfernen, Version 3.0.0, Vault-Installation | Build, Tests, eslint |

## Was der Nutzer selbst tun muss

- Zotero-API-Schlüssel mit Schreibrecht für die Gruppe anlegen (zotero.org → Settings → Security) und in den Plugin-Einstellungen eintragen.
- In ZotFlow einmal „Force update all library source notes“ ausführen, wenn sich die Vorlage ändert.
