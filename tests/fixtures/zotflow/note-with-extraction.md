---
zotflow-locked: true
zotero-key: ZD8V43VJ
library-id: 6784969
item-version: 47603
citationKey: anonymousauthorsWhatMustQuantization2026
title: What Must Quantization Preserve in Latent World Models?
itemType: preprint
creators:
  - Anonymous authors
publication: OpenReview
date: "2026"
year: 2026
doi:
extra: "ICLR 2027 submission (under review).\nRead_Status: Read\nRead_Status_Date: 2026-12-12T08:17:01.132Z"
collections:
  - "Mapping Review - LWM/06_Lesesammlung/03 Korpus nach Thema/"
  - "Mapping Review - LWM/06_Lesesammlung/03 Korpus nach Thema/E1 Kompression und Hardware/"
tags:
  - "#topic/E1"
---
# What Must Quantization Preserve in Latent World Models?
## Attachments
- [24488_What_Must_Quantization_P.pdf](obsidian://zotflow?type=open-attachment&libraryID=6784969&key=P4YKT63M)

## Notes
<!-- ZF_NOTE_BEG_MCFMS88H -->
**Volltext-Screening: include**

LeWM, DINO-WM und PLDM mit CEM auf Push-T.

<!-- ZF_NOTE_END_MCFMS88H -->

<!-- ZF_NOTE_BEG_TFX12345 -->
<!-- ZF_NOTE_META data-schema-version="9" -->
**TagFlow · LWM - Mapping Review**

```yaml
project: LWM - Mapping Review
schema_version: 1
included: true
review_status: preprint
D4_efficiency_method:
  - PTQ
D9_measurement_levels:
  - A encoder (layer error, activations)
  - D2 planning objective (cost, candidate ranking)
D6_strength:
  bits: W4 (main), W3, W4A4
  sparsity: not applicable
key_finding: "W4 sensitivity differs strongly between latent world models."
evidence:
  D4_efficiency_method: "Abstract: 'Under symmetric per-channel W4 quantization …'"
```

<!-- ZF_NOTE_END_TFX12345 -->

## Annotations
### 24488_What_Must_Quantization_P.pdf
> [!zotflow-highlight-#ffd400] [24488_What_Must_Quantization_P.pdf, p.3](obsidian://zotflow?type=open-annotation&libraryID=6784969&key=AN000001)
> > Rankings flip when the score error exceeds the candidate margin.
>
> <!-- ZF_ANNO_BEG_AN000001 -->
> Kernargument für RG1.
> <!-- ZF_ANNO_END_AN000001 -->
> #ranking #core
^AN000001

> [!zotflow-underline-#2ea8e5] [24488_What_Must_Quantization_P.pdf, p.7](obsidian://zotflow?type=open-annotation&libraryID=6784969&key=AN000002)
> > Module-MSE reaches 79.33%.
>
> <!-- ZF_ANNO_BEG_AN000002 -->
> 
> <!-- ZF_ANNO_END_AN000002 -->
^AN000002
