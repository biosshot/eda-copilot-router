import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  approximateKiCadArc,
  krtProjectNetOrder,
  krtUnorientableSlotPads,
  readKrtBoard,
  KrtFixedCopperChangedError,
  writeKrtBoard,
} from "../package-dist/backends/krt-codec.js"
import { importKiCadRoutingBoard } from "../package-dist/adapters/kicad.js"

const values = {
  clearanceMm: 0.2, edgeClearanceMm: 0.2, holeToHoleClearanceMm: 0.175,
  minTrackWidthMm: 0.127, preferredTrackWidthMm: 0.2,
  via: { minDiameterMm: 0.6, preferredDiameterMm: 0.6, minDrillMm: 0.3, preferredDrillMm: 0.3 },
}
const defaultValues = {
  ...values, clearanceMm: 0.25, holeToHoleClearanceMm: 0.2, preferredTrackWidthMm: 0.25,
}

const powerValues = {
  ...values, preferredTrackWidthMm: 0.4,
}
const impedanceValues = {
  ...values,
  impedanceOhm: 50,
  calculatedImpedanceOhm: 49.8,
  impedanceTolerancePercent: 10,
  impedanceReferenceNet: "GND",
  impedanceReferenceLayers: ["INNER_1"],
  impedanceCoplanarGapMm: 0.2,
}
assert.deepEqual(krtProjectNetOrder({
  default: defaultValues,
  nets: [
    { net: "GND", values: defaultValues },
    { net: "SIG_A", values },
    { net: "PWR", values: powerValues },
    { net: "SIG_B", values },
  ],
}), ["GND", "SIG_A", "SIG_B", "PWR"],
  "native original ordering must follow generated netclass groups, not lexicographic board order")
assert.deepEqual(krtProjectNetOrder({
  default: defaultValues,
  nets: [
    { net: "10", values: powerValues },
    { net: "2", values },
    { net: "SIG", values },
  ],
}), ["2", "10", "SIG"],
  "selector order must exactly mirror JSON project order for integer-like net names")
const board = {
  outline: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }], cutouts: [],
  layers: [
    { name: "TOP", index: 0, side: "top" }, { name: "INNER_1", index: 1, side: "inner" },
    { name: "INNER_2", index: 2, side: "inner" }, { name: "BOTTOM", index: 3, side: "bottom" },
  ],
  stackup: {
    boardThicknessMm: 1.6,
    layers: [
      { kind: "copper", layer: "TOP", thicknessMm: 0.035 },
      { kind: "dielectric", name: "PP_TOP", thicknessMm: 0.18, relativePermittivity: 4.2, material: "FR-4" },
      { kind: "copper", layer: "INNER_1", thicknessMm: 0.035 },
      { kind: "dielectric", name: "CORE", thicknessMm: 1.08, relativePermittivity: 4.2, material: "FR-4" },
      { kind: "copper", layer: "INNER_2", thicknessMm: 0.035 },
      { kind: "dielectric", name: "PP_BOTTOM", thicknessMm: 0.18, relativePermittivity: 4.2, material: "FR-4" },
      { kind: "copper", layer: "BOTTOM", thicknessMm: 0.035 },
    ],
    solderMask: {
      top: { thicknessMm: 0.01, relativePermittivity: 3.3 },
      bottom: { thicknessMm: 0.01, relativePermittivity: 3.3 },
    },
  },
  nets: [{ name: "N" }], components: [
    { designator: "J1", at: { x: 5, y: 5 }, rotationDeg: 0, side: "top" },
    { designator: "U2", at: { x: 5, y: 5 }, rotationDeg: 90, side: "top" },
    { designator: "B1", at: { x: 12, y: 5 }, rotationDeg: 90, side: "bottom" },
  ],
  pads: [
    { component: "J1", number: "", at: { x: 5, y: 5 }, rotationDeg: 0, layers: ["TOP", "INNER_1", "INNER_2", "BOTTOM"], shape: { kind: "circle", diameterMm: 1 }, hole: { shape: "round", diameterMm: 0.5, offset: { x: 0.1, y: -0.1 }, plated: false } },
    { component: "J1", number: "1", net: "N", at: { x: 8, y: 5 }, rotationDeg: 0, layers: ["TOP", "INNER_1", "INNER_2", "BOTTOM"], shape: { kind: "oval", widthMm: 2, heightMm: 1 }, hole: { shape: "slot", diameterMm: 0.5, slotLengthMm: 0.8, plated: true } },
    { component: "U2", number: "1", net: "N", at: { x: 5, y: 3 }, rotationDeg: 90, layers: ["TOP"], shape: { kind: "rect", widthMm: 2, heightMm: 1 } },
    { component: "B1", number: "1", net: "N", at: { x: 12, y: 3 }, rotationDeg: 90, layers: ["BOTTOM"], shape: { kind: "rect", widthMm: 2, heightMm: 1 } },
    { component: "B1", number: "2", net: "N", at: { x: 12, y: 7 }, rotationDeg: 90, layers: ["BOTTOM"], shape: { kind: "rect", widthMm: 2, heightMm: 1 } },
    { component: "B1", number: "3", net: "N", at: { x: 14, y: 5 }, rotationDeg: 90, layers: ["BOTTOM"], shape: { kind: "rect", widthMm: 2, heightMm: 1 } },
  ],
  keepouts: [{ layers: ["TOP"], polygon: { outer: [{ x: 10, y: 10 }, { x: 15, y: 10 }, { x: 15, y: 15 }, { x: 10, y: 15 }], holes: [[{ x: 11, y: 11 }, { x: 12, y: 11 }, { x: 12, y: 12 }, { x: 11, y: 12 }]] }, forbid: { tracks: true, vias: true, zones: true } }],
  rules: { default: defaultValues, nets: [{ net: "N", values: impedanceValues }] },
  copper: { fixed: {
    tracks: [{ net: "N", layer: "TOP", widthMm: 0.2, points: [{ x: 1, y: 18 }, { x: 4, y: 18 }, { x: 7, y: 18 }] }],
    vias: [
      { net: "N", at: { x: 4, y: 18 }, diameterMm: 0.6, drillMm: 0.3, fromLayer: "TOP", toLayer: "BOTTOM", type: "through" },
      { net: "N", at: { x: 6, y: 18 }, diameterMm: 0.3, drillMm: 0.1, fromLayer: "TOP", toLayer: "INNER_1", type: "micro" },
    ],
    zones: [
      { net: "N", layers: ["INNER_1"], outline: { outer: [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 4 }, { x: 1, y: 4 }], holes: [[{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 3 }, { x: 2, y: 3 }]] }, fill: { style: "solid" }, padConnection: { mode: "thermal", thermalGapMm: 0.2, spokeWidthMm: 0.25, spokeCount: 4, spokeAngleDeg: 45 }, removeIslandsBelowMm2: 1 },
      { layers: ["TOP"], outline: { outer: [{ x: 16, y: 1 }, { x: 19, y: 1 }, { x: 19, y: 4 }, { x: 16, y: 4 }] } },
    ],
  }, editable: {
    tracks: [{ net: "N", layer: "BOTTOM", widthMm: 0.2, points: [{ x: 1, y: 17 }, { x: 4, y: 17 }] }],
    vias: [
      { net: "N", at: { x: 4, y: 17 }, diameterMm: 0.6, drillMm: 0.3, fromLayer: "TOP", toLayer: "BOTTOM", type: "through" },
      { net: "N", at: { x: 6, y: 17 }, diameterMm: 0.5, drillMm: 0.2, fromLayer: "TOP", toLayer: "INNER_2", type: "blind-buried" },
    ],
    zones: [],
  } },
}

const directory = await mkdtemp(join(tmpdir(), "copilot-router-codec-"))
try {
  const { inputBoard, inputProject } = await writeKrtBoard({ board, rules: board.rules }, directory)
  const source = await readFile(inputBoard, "utf8")
  const project = JSON.parse(await readFile(inputProject, "utf8"))
  assert.equal(project.board.design_settings.rules.min_track_width, 0.127)
  assert.equal(project.board.design_settings.rules.min_clearance, 0.2)
  assert.equal(project.board.design_settings.rules.min_hole_to_hole, 0.175)
  assert.deepEqual(project.net_settings.classes, [
    {
      name: "Default", clearance: 0.25, track_width: 0.25,
      via_diameter: 0.6, via_drill: 0.3, diff_pair_width: 0.25, diff_pair_gap: 0.25,
    },
    {
      name: "Router_1", clearance: 0.2, track_width: 0.2,
      via_diameter: 0.6, via_drill: 0.3, diff_pair_width: 0.2, diff_pair_gap: 0.2,
    },
  ])
  assert.deepEqual(project.net_settings.netclass_assignments, { N: "Router_1" })
  assert.deepEqual(project.kicad_routing_tools.net_impedance, {
    N: { ohms: 50, differential: false, pair_gap: 0, coplanar_gap: 0.2 },
  }, "the project sidecar must retain native KRT impedance custody")
  assert.match(source, /\(stackup\r?\n[\s\S]*?\r?\n      \)\r?\n    \)/,
    "KRT 0.21.3 requires the physical stackup and setup closings on separate lines")
  assert.match(source, /\(layer "F\.Mask" \(type "Top Solder Mask"\) \(thickness 0\.01\) \(epsilon_r 3\.3\)\)/)
  assert.match(source, /\(layer "B\.Mask" \(type "Bottom Solder Mask"\) \(thickness 0\.01\) \(epsilon_r 3\.3\)\)/)
  assert.match(source, /\(0 "F\.Cu" signal\)[\s\S]*\(4 "In1\.Cu" signal\)[\s\S]*\(6 "In2\.Cu" signal\)[\s\S]*\(2 "B\.Cu" signal\)/)
  assert.match(source, /\(pad "" np_thru_hole circle\s+\(at 0\.1 -0\.1 0\)[\s\S]*?\(drill 0\.5 \(offset -0\.1 0\.1\)\)/,
    "a KiCad pad sits on its drill; the offset shifts the copper back to RoutingPad.at")
  assert.match(source, /\(drill oval 1\.3 0\.5\)/)
  assert.match(source, /\(property "Reference" "U2"[\s\S]*?\(pad "1" smd rect[\s\S]*?\(at 2 0 90\)/)
  assert.match(source, /\(property "Reference" "B1"[\s\S]*?\(pad "1" smd rect[\s\S]*?\(layers "B\.Cu" "B\.Mask" "B\.Paste"\)/)
  assert.match(source, /\(property "Reference" "B1"[\s\S]*?\(pad "3" smd rect\s+\(at 0 2 90\)/,
    "KRT board files keep bottom pad coordinates pre-mirrored and must not receive another X reflection")
  const roundTrip = await importKiCadRoutingBoard(inputBoard)
  assert.ok(roundTrip.board, JSON.stringify(roundTrip.diagnostics))
  assert.equal(roundTrip.board.stackup.layers.length, 7,
    "solder mask must not be imported as a dielectric layer")
  assert.deepEqual(roundTrip.board.stackup.solderMask, board.stackup.solderMask)
  assert.ok(Math.abs(roundTrip.board.stackup.layers.reduce((sum, layer) => sum + layer.thicknessMm, 0)
    + roundTrip.board.stackup.solderMask.top.thicknessMm
    + roundTrip.board.stackup.solderMask.bottom.thicknessMm - 1.6) < 1e-9)
  assert.deepEqual(roundTrip.board.pads.filter((pad) => pad.component === "B1").map((pad) => ({
    number: pad.number, at: pad.at, rotationDeg: pad.rotationDeg, layers: pad.layers,
  })), [
    { number: "1", at: { x: 12, y: 3 }, rotationDeg: 90, layers: ["BOTTOM"] },
    { number: "2", at: { x: 12, y: 7 }, rotationDeg: 90, layers: ["BOTTOM"] },
    { number: "3", at: { x: 14, y: 5 }, rotationDeg: 90, layers: ["BOTTOM"] },
  ])
  assert.match(source, /\(zone \(layer "F\.Cu"\)[\s\S]*?\(keepout \(tracks not_allowed\)/)
  assert.doesNotMatch(source, /thermal_bridge_(?:count|angle)/,
    "zone-only spoke metadata must not be written as invalid KiCad fill members")
  assert.match(source, /\(start 1 18\) \(end 4 18\)[\s\S]*?\(locked yes\)/,
    "fixed copper must remain immutable")
  assert.match(source, /\(start 1 17\) \(end 4 17\)[\s\S]*?\(net "N"\)\s+\(uuid/,
    "editable copper must stay unlocked for native KRT recovery")
  assert.match(source, /\(via micro \(at 6 18\)/, "fixed microvias must retain their KiCad marker")
  assert.match(source, /\(via blind \(at 6 17\)/, "editable blind/buried vias must retain their KiCad marker")
  const routedBoard = join(directory, "routed.kicad_pcb")
  const replaced = source
    .replace(/\s*\(segment\s+\(start 1 17\)[\s\S]*?\(uuid "[^"]+"\)\)/, "")
    .replace(/\)\s*$/, `
      (segment (start 5 17) (end 8 17) (width 0.2) (layer "B.Cu") (net "N")
        (uuid "00000000-0000-0000-0000-000000000099")))\n`)
  await writeFile(routedBoard, replaced, "utf8")
  const recovered = await readKrtBoard(inputBoard, routedBoard, board)
  assert.ok(recovered.copper.tracks.some((track) => track.layer === "BOTTOM"
    && track.points[0].x === 5 && track.points[1].x === 8), "KRT replacement copper must be returned")
  assert.ok(!recovered.copper.tracks.some((track) => track.points[0].y === 18),
    "fixed copper must not leak into backend-owned output")
  assert.ok(!recovered.copper.tracks.some((track) => track.points[0].x === 1 && track.points[0].y === 17),
    "ripped editable copper must not be merged back into backend-owned output")
  assert.equal(recovered.copper.vias.find((via) => via.at.x === 4 && via.at.y === 17)?.type, "through")
  assert.equal(recovered.copper.vias.find((via) => via.at.x === 6 && via.at.y === 17)?.type, "blind-buried",
    "KRT output parsing must not silently turn blind/buried vias into through vias")
  assert.ok(!recovered.copper.vias.some((via) => via.at.x === 6 && via.at.y === 18),
    "fixed microvias must not leak into backend-owned replacement copper")
  for (const [label, changed] of [
    ['moved track', replaced.replace('(start 1 18) (end 4 18)', '(start 1 18) (end 4 19)')],
    ['removed track', replaced.replace(/\s*\(segment\s+\(start 1 18\)[\s\S]*?\(uuid "[^"]+"\)\)/, '')],
    ['moved via', replaced.replace('(via micro (at 6 18)', '(via micro (at 7 18)')],
  ]) {
    assert.notEqual(changed, replaced, label)
    await writeFile(routedBoard, changed)
    await assert.rejects(readKrtBoard(inputBoard, routedBoard, board), KrtFixedCopperChangedError, label)
  }
  assert.ok((source.match(/\(polygon \(pts/g) ?? []).length >= 4, "zone and keepout hole contours must be serialized")
  const points = approximateKiCadArc({ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, 0.01)
  assert.ok(points.length > 3)
  assert.ok(points.some((point) => Math.hypot(point.x, point.y - 1) < 0.02), "arc approximation must pass through the selected sweep")

  // KiCad drills turn with their pad. A vertical slot (rotationDeg 90) in a
  // 1 x 2 mm vertical oval pad must stay inside the copper, and survive a
  // KiCad round trip; an angle a drill cannot take is covered by a round drill.
  const slotBoard = structuredClone(board)
  slotBoard.copper = { fixed: { tracks: [], vias: [], zones: [] }, editable: { tracks: [], vias: [], zones: [] } }
  slotBoard.pads = [45, 90, -90, 270].map((rotationDeg, index) => ({
    component: "J1", number: String(index + 1), net: "N", at: { x: 3 + index * 3, y: 8 }, rotationDeg: 0,
    layers: ["TOP", "INNER_1", "INNER_2", "BOTTOM"], shape: { kind: "oval", widthMm: 1, heightMm: 2 },
    hole: { shape: "slot", diameterMm: 0.5, slotLengthMm: 0.8, rotationDeg, plated: true },
  }))
  const slotDirectory = join(directory, "slot")
  await mkdir(slotDirectory)
  const { inputBoard: slotBoardPath } = await writeKrtBoard({ board: slotBoard, rules: slotBoard.rules }, slotDirectory)
  const slotSource = await readFile(slotBoardPath, "utf8")
  for (const number of ["2", "3", "4"]) {
    const pad = slotSource.match(new RegExp(`\\(pad "${number}"[\\s\\S]*?\\(size ([\\d.]+) ([\\d.]+)\\)[\\s\\S]*?\\(drill oval ([\\d.]+) ([\\d.]+)\\)`))
    assert.ok(pad, `pad ${number} must keep an oval drill`)
    const [, width, height, drillWidth, drillHeight] = pad.map(Number)
    assert.ok(drillWidth <= width && drillHeight <= height,
      `a vertical slot must not produce a drill wider than its copper: size ${width} x ${height}, drill ${drillWidth} x ${drillHeight}`)
  }
  assert.match(slotSource, /\(pad "1"[\s\S]*?\(drill 1\.3\)/, "a 45 degree slot becomes a round drill covering its length")
  assert.deepEqual(krtUnorientableSlotPads(slotBoard.pads).map((pad) => pad.number), ["1"],
    "only the 45 degree slot is reported as rounded")
  const slotRoundTrip = await importKiCadRoutingBoard(slotBoardPath)
  assert.deepEqual(slotRoundTrip.board.pads.find((pad) => pad.number === "2").hole,
    { shape: "slot", diameterMm: 0.5, slotLengthMm: 0.8, rotationDeg: 90, plated: true })

  // Offset drills: KiCad and KRT read the pad (at) as the drill and rotate
  // (drill (offset)) by the negated pad angle to place the copper (KRT
  // kicad_parser.py #324/#325), on both board sides. Through the codec, drill
  // and copper must stay where padHoleGeometry and RoutingPad.at put them, and
  // a KiCad round trip must return the same pad.
  const offsetBoard = structuredClone(slotBoard)
  offsetBoard.components = [
    { designator: "C1", at: { x: 10, y: 10 }, rotationDeg: 90, side: "top" },
    { designator: "C2", at: { x: 20, y: 10 }, rotationDeg: 30, side: "bottom" },
  ]
  offsetBoard.pads = [
    { component: "C1", number: "1", net: "N", at: { x: 12, y: 10 }, rotationDeg: 90,
      layers: ["TOP", "INNER_1", "INNER_2", "BOTTOM"], shape: { kind: "circle", diameterMm: 1.6 },
      hole: { shape: "round", diameterMm: 0.8, offset: { x: 0.3, y: 0.1 }, plated: true } },
    { component: "C2", number: "1", net: "N", at: { x: 21, y: 11 }, rotationDeg: 30,
      layers: ["TOP", "INNER_1", "INNER_2", "BOTTOM"], shape: { kind: "rect", widthMm: 2, heightMm: 1.4 },
      hole: { shape: "round", diameterMm: 0.6, offset: { x: -0.2, y: 0.25 }, plated: false } },
  ]
  const offsetDirectory = join(directory, "offset")
  await mkdir(offsetDirectory)
  const { inputBoard: offsetBoardPath } = await writeKrtBoard({ board: offsetBoard, rules: offsetBoard.rules }, offsetDirectory)
  const offsetSource = await readFile(offsetBoardPath, "utf8")
  const turn = (point, degrees) => {
    const radians = degrees * Math.PI / 180
    return { x: point.x * Math.cos(radians) - point.y * Math.sin(radians), y: point.x * Math.sin(radians) + point.y * Math.cos(radians) }
  }
  const near = (left, right) => Math.hypot(left.x - right.x, left.y - right.y) < 1e-5
  for (const pad of offsetBoard.pads) {
    const footprint = offsetSource.match(new RegExp(`\\(at ([-\\d.]+) ([-\\d.]+) ([-\\d.]+)\\)\\s+\\(property "Reference" "${pad.component}"[\\s\\S]*?\\(pad "1" \\w+ \\w+\\s+\\(at ([-\\d.]+) ([-\\d.]+) ([-\\d.]+)\\)[\\s\\S]*?\\(drill [\\d.]+(?: \\(offset ([-\\d.]+) ([-\\d.]+)\\))?\\)`))
    assert.ok(footprint, `${pad.component} pad must be written`)
    const [fx, fy, fa, lx, ly, pa, ox = 0, oy = 0] = footprint.slice(1).map(Number)
    const local = turn({ x: lx, y: ly }, -fa)
    const drill = { x: fx + local.x, y: fy + local.y }
    const shift = turn({ x: ox, y: oy }, -pa)
    const copper = { x: drill.x + shift.x, y: drill.y + shift.y }
    const expectedDrill = turn(pad.hole.offset, pad.rotationDeg)
    assert.ok(near(drill, { x: pad.at.x + expectedDrill.x, y: pad.at.y + expectedDrill.y }),
      `${pad.component}: KRT must read the drill where padHoleGeometry puts it, got ${JSON.stringify(drill)}`)
    assert.ok(near(copper, pad.at), `${pad.component}: KRT must read the copper at RoutingPad.at, got ${JSON.stringify(copper)}`)
  }
  const offsetRoundTrip = await importKiCadRoutingBoard(offsetBoardPath)
  for (const pad of offsetBoard.pads) {
    const imported = offsetRoundTrip.board.pads.find((item) => item.component === pad.component)
    assert.ok(near(imported.at, pad.at) && near(imported.hole.offset, pad.hole.offset),
      `${pad.component}: KiCad round trip must keep copper and drill, got ${JSON.stringify([imported.at, imported.hole.offset])}`)
  }
  console.log("KRT codec contract: ok")
} finally {
  await rm(directory, { recursive: true, force: true })
}
