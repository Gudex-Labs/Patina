# Dependency and asset inventory — draft for release review

This inventory comes from the supplied `package-lock.json`, local vendored LICENSE files and recipe provenance. It is **not** the full set of redistribution notices or legal clearance. The owner selected MIT for Patina software and free commercial use without standalone paid resale for Patina-owned graphics (ASSET-LICENSE.txt). Other release legal documents remain under review.

| Item | Version / license information in local files | Release action |
|---|---|---|
| Electron | 45.5.0, MIT (lock) | Carry all Electron runtime licenses/Chromium notices from actual distributable. |
| pngjs | 7.0.0, MIT (lock) | Include installed package copyright/license text. |
| jpeg-js | 0.4.4, BSD-3-Clause (lock) | Include actual installed package copyright/license text. |
| Gudex SDK | 1.0.0, MIT, `vendor/gudex-sdk/LICENSE` | Preserve license and notice. |
| Pako inflate | vendored implementation, MIT, `vendor/pako/LICENSE` | Preserve license; confirm upstream version/provenance against bundled source. |
| ambientCG materials | CC0-1.0 metadata from download script/catalog | Verify downloaded recipes; retain original asset IDs, sources and catalog report. Source: https://docs.ambientcg.com/license/ . |
| Patina starter meshes, masks, brushes and HDR utilities | authored for project; manifest and asset docs | ASSET-LICENSE.txt; confirm original authorship and provenance before distribution. |
| Patina icon | approved AI-generated illustration (`assets/brand/APPROVED-ICON.md`) | Owner approval for release; check name and visual branding. |
| Adobe references | research only (`docs/REFERENCE-SOURCES.md`) | Do not ship as product assets or misrepresent as Patina UI. |

The lock additionally lists dev/toolchain packages with MIT, ISC, Apache-2.0 and BlueOak-1.0.0 metadata. Do not ship development dependencies unnecessarily. Generate final notices from the exact packaged dependency tree and real runtime, not this draft. Review `npm audit` with network access on owner machine, record results; no current vulnerability status asserted here. No publication performed.
