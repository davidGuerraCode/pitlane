---
name: color
description: Use when the look is wrong ("está muy frío", "usa el look de tarde", "se ve lavado", "LUT equivocado"). Chains the camera's technical log→Rec.709 LUT and the Brand Kit creative LUT, and writes a before/after still.
---

# color

**Reads:** `02_work/media.json` (camera), `brand.yaml` → `cameras[].technicalLut`, `creativeLut`; `.cube` files in `brand-kit/luts/`.
**Writes:** `02_work/grade.json` (`GradeSchema`), `02_work/grade-compare.jpg` (left original, right graded).

Re-run: `pitlane run <proyecto> --only color`

**Change the look:** set `creativeLut: luts/<file>.cube` in `brand.yaml` (or `null`), then `pitlane run <proyecto>` — only color and preview re-run. Show the user `grade-compare.jpg`.
**Missing LUT error** names the exact path: the user must download the official Apple Log / DJI D-Log M LUTs into `brand-kit/luts/`.

**Then re-run:** `pitlane run <proyecto> --from preview`.

**When color is skipped or the log LUT is not applied:** the technical LUT only applies to ≥10-bit footage (`media.json → bitDepth`). An 8-bit file from a log camera is a graded export (e.g. from DJI Mimo or Photos) and gets a `⚠` warning instead. With no technical or creative LUT, the stage is `skipped` ("sin LUT que aplicar").
