---
tagflow-project: true
name: LWM - Mapping Review
library: group:6784969
collection: 06_Lesesammlung/03 Korpus nach Thema
subcollections-as: topic
schema-version: 1
description: Systematisches Mapping Review zu Kompression, Robustheit und Evaluation latenter World Models für die Planung.
---
# LWM - Mapping Review

Projektdefinition für TagFlow Research. Die YAML-Blöcke pflegt der Schema-Editor; Text außerhalb der Blöcke bleibt erhalten.

## Felder

```yaml tagflow-fields
title:
  short: Titel
  label: Titel
  type: text
  role: title
venue:
  short: Venue
  label: Venue
  type: text
  role: venue
review_status:
  short: Status
  label: Review-Status
  type: single
  role: status
  values:
    - peer-reviewed
    - preprint
    - unclear
  evidence: false
axes:
  short: Achsen
  label: Achsen
  type: multi
  values:
    - Efficiency
    - Evaluation
    - Robustness
D1_model_class:
  short: D1
  label: Modellklasse
  type: multi
  values:
    - WM as verifier/monitor of another policy
    - end-to-end latent WM
    - frozen-encoder latent WM
    - navigation WM
    - recurrent/RSSM WM
    - world-action model
D2_encoder:
  short: D2
  label: Encoder
  type: multi
  values:
    - CLIP / SigLIP
    - CNN
    - DINO
    - DINOv2
    - DINOv3
    - I-JEPA
    - MAE
    - V-JEPA / V-JEPA 2
    - not reported
    - own ViT
D2_encoder_size:
  short: D2b
  label: Encodergröße
  type: text
D3_planner:
  short: D3
  label: Planer
  type: multi
  values:
    - CEM / iCEM
    - MPPI
    - gradient-based
    - learned / amortized planner
    - policy
    - re-ranking of proposals
    - safety filter / monitor
    - tree or graph search
D4_efficiency_method:
  short: D4
  label: Effizienzmethode
  type: multi
  values:
    - PTQ
    - QAT
    - amortized planning
    - distillation
    - efficient rollout
    - hardware or system optimization
    - latent-dimension reduction
    - none
    - pruning
    - small architecture
    - token reduction
D5_module:
  short: D5
  label: Modul
  type: multi
  values:
    - encoder
    - not applicable
    - planner
    - predictor
    - whole system
D6_strength:
  short: D6
  label: Stärke berichtet
  type: object
  keys:
    bits: Bits
    granularity: Granularität
    method: Methode
    sparsity: Sparsity
    tokens: Tokens
    speedup: Speed-up
    other: Sonstiges
D7_shift:
  short: D7
  label: Verschiebung
  type: multi
  values:
    - OOD states
    - adversarial / poisoning
    - background / distractor
    - camera / viewpoint
    - color / texture
    - dynamics / physics
    - image corruption (blur, noise, occlusion, weather)
    - layout / geometry
    - lighting
    - none
    - sim-to-real
    - timing (frame drop, delay)
D8_efficiency_hardware:
  short: D8a
  label: Hardware (Kosten)
  type: multi
  values:
    - Jetson / edge GPU
    - desktop / server GPU
    - measured, device not named
    - none
    - other embedded
D8_success_setting:
  short: D8b
  label: Setting (Erfolg)
  type: multi
  values:
    - offline data only
    - real robot
    - simulation
D9_measurement_levels:
  short: D9
  label: Messebene
  type: multi
  values:
    - A encoder (layer error, activations)
    - B representation (distances, probes)
    - C perception (task on images)
    - D prediction (open-loop error)
    - D2 planning objective (cost, candidate ranking)
    - E system (closed-loop success)
  codes:
    A: A Encoder
    B: B Repräsentation
    C: C Wahrnehmung
    D: D Vorhersage
    D2: D2 Planungsziel
    E: E System
D10_metrics:
  short: D10
  label: Metriken
  type: multi
  facet: false
  matrix: false
D11_calibration_data:
  short: D11
  label: Kalibrierdaten
  type: multi
  values:
    - none
    - not applicable
    - not reported
    - planner rollouts
    - target-domain data
    - training data
D12_environment_categories:
  short: D12
  label: Umgebungskategorie
  type: multi
  values:
    - Autonomes Fahren (nuScenes, NAVSIM, CARLA)
    - DMC (inkl. Reacher)
    - Deformable / Objekte (Rope, Granular, PushObj)
    - Meta-World
    - Navigationsdaten und -simulation (RECON, SCAND, Habitat, Gazebo)
    - OGBench
    - Offline-Roboterdaten (DROID, Bridge, RoboNet, BAIR, 1X)
    - PointMaze / AntMaze
    - Push-T
    - 'Realer Roboter: Manipulation'
    - 'Realer Roboter: Navigation, Lokomotion, UAV, AUV'
    - Simulierte Manipulation (LIBERO, CALVIN, RoboCasa, robosuite, ManiSkill, Isaac)
    - Sonstige
    - Synthetisch, Video oder Spiele
    - Two-Room / Four-Room
    - Wall
D12_environments:
  short: D12e
  label: Umgebungen
  type: multi
  facet: false
  matrix: false
D12_environment_categories_note:
  short: D12n
  label: Hinweis zu D12
  type: text
D13_research_type:
  short: D13
  label: Forschungstyp
  type: multi
  values:
    - benchmark / platform
    - evaluation study
    - method
    - theory / formal analysis
D14_statistics:
  short: D14
  label: Statistik berichtet
  type: object
  keys:
    episodes: Episoden
    seeds: Seeds
    uncertainty: Unsicherheit
D15_code:
  short: D15
  label: Code
  type: single
  values:
    - announced
    - 'no'
    - not reported
    - 'yes'
D16_task_drives_compression:
  short: D16
  label: Task-getrieben
  type: single
  values:
    - 'no'
    - not applicable
    - 'yes'
X_efficiency_x_robustness:
  short: X1
  label: Effizienz × Shift
  type: single
  values:
    - 'no'
    - 'yes'
X_compression_vs_success_proxy:
  short: X2
  label: Proxy für Erfolg
  type: single
  values:
    - 'no'
    - 'yes'
source:
  short: Quelle
  label: Quelle
  type: single
  role: source
  evidence: false
key_finding:
  short: Kernaussage
  label: Kernaussage
  type: text
  role: key_finding
schema_gaps:
  short: Schemalücken
  label: Schemalücken
  type: text
  role: comment
```

## Ein- und Ausschlusskriterien

```yaml tagflow-criteria
include: []
exclude: {}
```

## Gruppen

```yaml tagflow-groups
frozen_encoder:
  label: Frozen Encoder
  field: D1
  eq: frozen-encoder latent WM
compression:
  label: Kompression
  field: D4
  in:
    - PTQ
    - QAT
    - pruning
    - distillation
    - token reduction
    - latent-dimension reduction
weight_compression:
  label: Gewichtskompression
  field: D4
  in:
    - PTQ
    - QAT
    - pruning
shift_tested:
  label: Verschiebung getestet
  field: D7
  exists: true
visual_shift:
  label: Visuelle Verschiebung
  field: D7
  in:
    - color / texture
    - lighting
    - background / distractor
    - camera / viewpoint
    - image corruption (blur, noise, occlusion, weather)
edge_hw:
  label: Edge-Hardware
  field: D8a
  in:
    - Jetson / edge GPU
    - other embedded
real_robot:
  label: Realer Roboter
  field: D8b
  eq: real robot
level_A:
  label: Ebene A
  field: D9
  eq: A
level_D2:
  label: Ebene D2
  field: D9
  eq: D2
task_driven:
  label: Task-getrieben
  field: D16
  eq: 'yes'
x1:
  label: Eff × Shift (X1)
  field: X1
  eq: 'yes'
x2:
  label: Proxy (X2)
  field: X2
  eq: 'yes'
code_available:
  label: Code verfügbar
  field: D15
  eq: 'yes'
```

## Lücken

```yaml tagflow-gaps
- id: RG1-PTQ
  title: 'RG1 Kompression latenter WMs: PTQ'
  question: Wie viele Arbeiten quantisieren ein latentes WM nach dem Training?
  query:
    field: D4
    eq: PTQ
  context_query:
    group: compression
  context_label: Kompression gesamt
  thresholds:
    open: 0
    thin: 2
  note: 12 PTQ; meist DINO-WM, LeWM und PLDM auf Push-T, Wall, Two-Room. PTQ in-distribution ist voll (5 Arbeiten seit Nov. 2026).
  matrix:
    preset: d4_x_gaps
- id: RG1-pruning
  title: 'RG1 Kompression latenter WMs: Pruning'
  question: Prunt eine Arbeit ein latentes WM?
  query:
    field: D4
    eq: pruning
  context_query:
    group: compression
  context_label: Kompression gesamt
  thresholds:
    open: 0
    thin: 2
  note: 1 Pruning-Arbeit (R3ZCFCLF, pixelbasiertes TD-MPC auf einem inversen Pendel). Pruning ViT-basierter WMs offen.
  matrix:
    preset: d4_x_gaps
- id: RG1-QAT
  title: 'RG1 Kompression latenter WMs: QAT'
  question: Trainiert eine Arbeit ein latentes WM quantisierungsbewusst?
  query:
    field: D4
    eq: QAT
  context_query:
    group: compression
  context_label: Kompression gesamt
  thresholds:
    open: 0
    thin: 2
  note: 0 QAT.
  matrix:
    preset: d4_x_gaps
- id: RG2
  title: RG2 Kompression × visuelle Verschiebung
  question: Prüft eine Arbeit ein gewichtskomprimiertes WM unter visueller Verschiebung?
  query:
    all:
      - group: weight_compression
      - group: visual_shift
      - group: x1
  context_query:
    all:
      - group: compression
      - group: x1
  context_label: andere Kompression × Shift (X1)
  thresholds:
    open: 0
    thin: 2
  note: 0 / 226; 6 Arbeiten kombinieren andere Kompression mit Shift. Offen, klarster Beitrag.
  matrix:
    preset: d4_x_d7
- id: RG3
  title: RG3 Billiger Vorhersager des Erfolgs komprimierter Modelle
  question: Wird ein billiges Maß als Vorhersager des Planungserfolgs komprimierter Modelle unter Verschiebung getestet?
  query:
    all:
      - group: x2
      - group: compression
      - group: shift_tested
  context_query:
    all:
      - group: x2
      - group: compression
  context_label: Proxy ∧ Kompression (ohne Shift-Bedingung)
  thresholds:
    open: 0
    thin: 2
  note: ZD8V43VJ (Rangwechsel vs. Marge), FLSVPBBN (Fehlerort), TAY9Q9MQ (VIScore, unkomprimiert). In-distribution weitgehend besetzt; unter Verschiebung offen.
  papers:
    - ZD8V43VJ
    - FLSVPBBN
    - TAY9Q9MQ
  matrix:
    preset: d4_x_gaps
- id: RG4
  title: RG4 Kalibrierung auf vom Planer besuchten Zuständen der Einsatzumgebung
  question: Kalibriert eine Arbeit die Kompression mit Daten aus der Zielumgebung oder Planer-Rollouts und testet unter Verschiebung?
  query:
    all:
      - group: compression
      - field: D11
        in:
          - target-domain data
          - planner rollouts
      - group: shift_tested
  context_query:
    all:
      - group: compression
      - field: D11
        in:
          - target-domain data
          - planner rollouts
  context_label: Kompression ∧ Zieldaten/Rollouts (ohne Shift)
  thresholds:
    open: 0
    thin: 2
  note: ZD8V43VJ Module-MSE, KRDETJVJ rollout-aware, FLSVPBBN globale FP-Supervision; Daten aus Training oder Planer-Rollouts. Ziel besetzt; Daten aus der Zielumgebung unter Shift offen.
  papers:
    - ZD8V43VJ
    - KRDETJVJ
    - FLSVPBBN
  matrix:
    preset: d4_x_d11
- id: RG5
  title: RG5 Räumliche Information im komprimierten Encoder
  question: Misst eine Arbeit auf Encoder-Ebene (A) nach Kompression?
  query:
    all:
      - group: level_A
      - group: compression
  context_query:
    group: level_A
  context_label: Ebene A gesamt
  thresholds:
    open: 0
    thin: 2
  note: '7 Arbeiten messen auf Ebene A; keine prüft räumliche Information nach Kompression. Die räumliche Information selbst ist kein extrahiertes Merkmal: die Abfrage zählt nur Ebene A ∧ Kompression. Außerhalb des Reviews, indirekt gestützt.'
  matrix:
    preset: d5_x_d9
- id: RG6
  title: RG6 Komprimierte Planung auf eingebetteter Hardware
  question: Läuft ein gewichtskomprimiertes WM auf eingebetteter Hardware?
  query:
    all:
      - group: edge_hw
      - group: weight_compression
  context_query:
    group: edge_hw
  context_label: Edge-Hardware gesamt
  thresholds:
    open: 0
    thin: 2
  note: 10 auf eingebetteten Geräten, 3 davon quantisiert (plus 1 Pruning); keine Energie für komprimierte WMs auf realem Gerät; keine Budgetverteilung über Bitbreite, Tokens und Planer.
  matrix:
    preset: d4_x_d8a
- id: Z1
  title: Token-Reduktion und Quantisierung bei gleicher Latenz
  question: Vergleicht eine Arbeit Token-Reduktion und Quantisierung bei gleicher Latenz?
  query: null
  context_query:
    all:
      - field: D4
        eq: PTQ
      - field: D4
        eq: token reduction
  context_label: Arbeiten mit PTQ und Token-Reduktion
  note: Nie bei gleicher Latenz verglichen (Mapping Review 3.6). Nicht aus den Feldern berechenbar.
  papers: []
- id: Z2
  title: Wiederherstellung nach Quantisierung unter Verschiebung
  question: Wird die Wiederherstellung nach Quantisierung unter Verschiebung geprüft?
  query: null
  note: Wiederherstellung nach Quantisierung nur in-distribution veröffentlicht (FLSVPBBN). Nicht aus den Feldern berechenbar.
  papers:
    - FLSVPBBN
```

## Geplantes Paper

```yaml tagflow-planned
label: Geplantes Paper 1
topic: E1 Kompression und Hardware
values:
  D1:
    - frozen-encoder latent WM
    - end-to-end latent WM
  D2:
    - DINOv2
    - own ViT
  D3:
    - CEM / iCEM
  D4:
    - PTQ
  D5:
    - encoder
    - predictor
  D7:
    - color / texture
    - lighting
    - background / distractor
  D8a:
    - Jetson / edge GPU
    - desktop / server GPU
  D8b:
    - simulation
    - real robot
  D9:
    - A
    - B
    - D2
    - E
  D11:
    - target-domain data
    - planner rollouts
  X1:
    - 'yes'
  X2:
    - 'yes'
  D16:
    - 'yes'
```

## Filter-Presets

```yaml tagflow-presets
weight_compression:
  label: Gewichtskompression
  filter:
    facets:
      group:
        weight_compression: 1
    modes: {}
    search: ''
visual_shifts:
  label: Visuelle Shifts
  filter:
    facets:
      group:
        visual_shift: 1
    modes: {}
    search: ''
core_neighbours:
  label: Kern-Nachbarn (Tabelle 3.4)
  filter:
    facets: {}
    modes: {}
    search: ''
  scope:
    label: Kern-Nachbarn (Tabelle 3.4)
    keys:
      - TSGKNPA2
      - DQ3CMD8R
      - ZAQRSVI9
      - KRDETJVJ
      - 4Q8543AM
      - 4G27LMUU
      - GB94ZBP8
      - ZD8V43VJ
      - FLSVPBBN
      - UYDRHP9P
      - R3ZCFCLF
      - HSIHDJEW
      - 22YKFLYI
      - EVNDEFFN
      - 5NA3HNRL
      - KMTJPMLD
      - 6CYZ2NEQ
      - WDDVMBAL
      - V7IDN694
      - VAKBWJ7G
      - TAY9Q9MQ
```

## Matrix-Presets

```yaml tagflow-matrix
- id: topic_x_features
  label: Thema × Merkmale (Tabelle 3.2)
  rows:
    field: topic
  cols:
    field: group
    values:
      - frozen_encoder
      - compression
      - shift_tested
      - edge_hw
      - real_robot
      - level_A
      - level_D2
      - task_driven
      - x1
      - x2
- id: d4_x_gaps
  label: D4-Methode × Lückenmerkmale (Tabelle 3.3)
  rows:
    field: D4
    values:
      - QAT
      - pruning
      - PTQ
      - distillation
      - latent-dimension reduction
      - token reduction
      - amortized planning
      - efficient rollout
      - small architecture
      - hardware or system optimization
      - none
  cols:
    field: group
    values:
      - shift_tested
      - x1
      - x2
      - task_driven
      - edge_hw
      - real_robot
      - level_A
      - level_D2
- id: d4_x_d7
  label: D4 × D7 (Kompression gegen Verschiebung, RG2)
  rows:
    field: D4
  cols:
    field: D7
- id: d4_x_d8a
  label: D4 × D8a (Methode gegen Hardware, RG6)
  rows:
    field: D4
  cols:
    field: D8a
- id: d4_x_d11
  label: D4 × D11 (Methode gegen Kalibrierdaten, RG4)
  rows:
    field: D4
  cols:
    field: D11
- id: d5_x_d9
  label: D5 Modul × D9 Messebene
  rows:
    field: D5
  cols:
    field: D9
- id: d2_x_d4
  label: D2 Encoder × D4
  rows:
    field: D2
  cols:
    field: D4
- id: d12_x_topic
  label: D12-Kategorie × Thema
  rows:
    field: D12
  cols:
    field: topic
```

## Gewichte der Ähnlichkeit

```yaml tagflow-weights
D1: 1
D2: 1
D3: 1
D4: 2
D5: 1
D7: 1
D9: 1
D12: 0.5
topic: 1
```
