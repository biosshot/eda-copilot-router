# Changelog

## Unreleased

- EasyEDA WASM now keeps routes clear of NPTH pad drills. Each non-plated
  `RoutingPad.hole` outside the routed nets becomes an all-layer prohibited
  region, so a track keeps the net clearance from a bare tooling hole whose
  drill is wider than its pad copper. KRT already receives these pads as
  `np_thru_hole` drills.
- KRT now writes a slot turned a quarter relative to its pad as
  `(drill oval W H)` with the axes swapped; it was written along the pad axis,
  so a vertical slot in a vertical oval pad stuck out of the copper. A slot at
  any other angle, which a KiCad drill cannot take, becomes a round drill of
  the slot length with a `KRT_SLOT_DRILL_ROUNDED` warning. The KiCad adapter
  imports a taller-than-wide oval drill as a slot with `rotationDeg: 90`.
- KRT now places offset drills where `padHoleGeometry` puts them. KiCad and
  KRT read a pad's `(at)` as the drill and `(drill (offset))` as the copper
  shift, but the codec wrote the copper centre and the hole offset, so KRT
  saw the drill at the copper centre and the copper moved away from it. The
  codec now anchors such a pad at its drill and writes the copper shift; the
  KiCad adapter converts the other way, on both board sides, so a round trip
  is exact.

## 0.3.2 - 2026-09-19

- EasyEDA WASM now skips differential pairs that are already fully connected,
  avoiding redundant provisional copper and routing work.

- Plane stitching now searches beside target-net pads before adding its grid,
  including with viaInPad=false. Through vias respect obstacles on all copper
  layers; unavailable pad connections produce PLANE_STITCH_PAD_NOT_PLACED warnings.

- Regularize compact polygon outlines with protected cores, foreign-obstacle
  clearance and guarded shallow-bay cleanup. Deep routing corridors, board-edge
  concavities and area budgets fail closed instead of being filled aggressively.

## 0.3.1 - 2026-09-12

- Support four-layer Hybrid routing and explicit disabled routing layers across
  preflight, EasyEDA WASM, KRT and result validation.
- Preserve native pad-link identity and disabled-layer constraints through the
  EasyEDA WASM, Hybrid and KRT adapter boundaries.
- Upgrade the managed KiCadRoutingTools release to 0.22.0 with verified archive
  metadata and updated cache checks. Preserve per-net project clearances under
  the new Default-class meaning of --clearance without using --clearance-ceiling.

- Route and audit GND and /GND like other nets in KRT, Hybrid, and EasyEDA WASM,
  including fanout and recovery. Explicit onlyNets/ignoreNets still control scope.
  The deprecated krtUnplannedGroundNets helper remains callable and returns an empty list.
- Stop forcing QFN via-in-pad and default plane stitching viaInPad to false.
  Explicit DSL stitching opt-in remains available; ordinary KRT same-net pad
  clearance policy is unchanged.

## 0.3.0 - 2026-09-01

- Add the Hybrid backend: on boards with at most two copper layers bundled
  EasyEDA WASM makes one global provisional route over all non-plane nets, then
  the shared KRT workflow replaces unverified hard-constraint copper and repairs
  true leftovers; locally compliant via-forbid/layer-only copper is retained
  for KRT audit, and multilayer routing remains full KRT.
- Preserve every leaf-backend diagnostic across preflight/runtime fallback and
  return the best semantically graded usable checkpoint as `partial` whenever
  a degraded route can still be applied.
- Upgrade the managed KiCadRoutingTools backend from `0.20.4` to `0.21.3`,
  including the new release archive integrity pin and runtime capability gate.
- Consume `route.py --json-out` as the authoritative merged reconciliation
  result and retain `JSON_SUMMARY_MIN` for compact machine-readable evidence.
- Document measured improvements, compatibility changes, and A/B regressions in
  `docs/krt-0.21.3-upgrade-report.md`.
- Add a pinned, private portable CPython fallback for machines without Python.
- Install KRT dependencies from the pinned runtime's `requirements.txt` into a
  versioned router cache instead of hardcoding or modifying global packages.
- Hide `maxVias` from the public routing DSL; via-count guardrails are
  implementation-owned.
- Raise the implementation-owned plane and explicit stitching-via guardrails
  from 500 to 4096 vias per plane or `viaStitch(...)` intent.
- Broaden Python discovery across virtualenv, Conda, installed KiCad/Python,
  pyenv, Windows launcher, macOS framework/Homebrew, and versioned PATH
  candidates, normalizing successful probes to an absolute interpreter path.
- Exercise the real bundled EasyEDA WASM Hybrid fallback with an empty offline
  KRT cache on Windows, Linux, and macOS CI; KRT absence remains a visible
  `partial` degradation while useful EasyEDA copper is retained.

## 0.2.1 - 2026-08-22

- Preserve all existing native copper unless `clearRouting()` explicitly
  selects its nets and item kinds for deletion.
- Keep stackup-only application from touching unlocked routing copper.
- Preserve unchanged native KiCad objects instead of recreating their geometry.

## 0.2.0 - 2026-08-22

- Materialize `stack(...)` as the effective physical layer table before copper
  planning and KRT routing, including two-to-four-layer routing in one call.
- Return applied stackup data through `RoutingResult` and write it through the
  standalone KiCad adapter before routed copper.
- Add the `applyStackup()` and KRT-free `runCopper()` DSL terminals.
- Import unlocked KiCad tracks, vias, and zones as editable by default while
  preserving native locked copper as fixed.
- Return retained editable copper as part of the complete replacement result.

## 0.1.0 - 2026-08-22

- Initial public release of the EDA-neutral router, KRT backend, routing DSL,
  standalone KiCad adapter/CLI, and no-KiCad CI coverage.
