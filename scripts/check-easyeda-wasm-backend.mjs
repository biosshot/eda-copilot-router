import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import {
  bundledEasyEdaWasmAssets,
  createEasyEdaWasmBackend,
  createEasyEdaWasmWorkerEngine,
} from "../package-dist/backends/easyeda-wasm.js"
import { resolveRoutePlan } from "../package-dist/core/index.js"
import { compileRoutingDsl } from "../package-dist/intent/index.js"

const emptyCopper = { tracks: [], vias: [], zones: [] }
const values = {
  clearanceMm: 0.2,
  edgeClearanceMm: 0.2,
  minTrackWidthMm: 0.15,
  preferredTrackWidthMm: 0.2,
  via: {
    minDiameterMm: 0.45,
    preferredDiameterMm: 0.6,
    minDrillMm: 0.2,
    preferredDrillMm: 0.3,
  },
}
const board = {
  outline: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 10 }],
  cutouts: [],
  layers: [
    { name: "TOP", index: 0, side: "top" },
    { name: "BOTTOM", index: 31, side: "bottom" },
  ],
  nets: ["A", "B", "GND"].map((name) => ({ name })),
  components: [
    { designator: "J1", at: { x: 2, y: 2 }, rotationDeg: 0, side: "top" },
    { designator: "J2", at: { x: 18, y: 8 }, rotationDeg: 0, side: "bottom" },
  ],
  pads: ["A", "B", "GND"].flatMap((net, index) => [
    {
      component: "J1", number: String(index + 1), net,
      at: { x: 2, y: 2 + index * 2 }, rotationDeg: 0, layers: ["TOP"],
      shape: { kind: "circle", diameterMm: 0.8 },
    },
    {
      component: "J2", number: String(index + 1), net,
      at: { x: 18, y: 2 + index * 2 }, rotationDeg: 0, layers: ["BOTTOM"],
      shape: { kind: "circle", diameterMm: 0.8 },
    },
  ]),
  keepouts: [],
  rules: { default: values, nets: [] },
  copper: {
    fixed: emptyCopper,
    editable: {
      tracks: [{
        id: "retained", net: "B", layer: "TOP", widthMm: 0.2,
        points: [{ x: 2, y: 4 }, { x: 4, y: 4 }],
      }],
      vias: [], zones: [],
    },
  },
}
const baseProgram = compileRoutingDsl("runRouting()")
const program = { ...baseProgram, onlyNets: ["A"] }
const request = {
  board,
  program,
  rules: board.rules,
  plan: resolveRoutePlan(board, program, board.rules),
}

let capturedInput
const backend = createEasyEdaWasmBackend({
  async engine(input) {
    capturedInput = input
    return {
      progress: 1,
      routabitity: 1,
      traces: [{ id: "new-a", layer: 1, net: "A", width: 0.2, path: [[-8, 3], [8, 3]] }],
      vias: [],
    }
  },
})
const result = await backend.route(request)
assert.equal(result.status, "complete")
assert.deepEqual(
  capturedInput.nets.filter((item) => item.routing).map((item) => item.net),
  ["A"],
  "WASM routing scope must come from request.plan, not every visible board net",
)
assert.equal(capturedInput.nets.find((item) => item.net === "B").routing, false)
assert.equal(capturedInput.nets.find((item) => item.net === "GND").routing, false)
assert.equal(capturedInput.components.routing_pad_1.layer, 1,
  "synthetic pad carriers must stay on the front side so physical pad layers are not mirrored twice")
assert.deepEqual(capturedInput.footprints.routing_footprint_1.pads.p0.layers, [2],
  "a physical bottom pad must remain layer 2 in the EasyEDA footprint")
assert.equal(result.metrics.openNetCount, 0)
assert.deepEqual(result.metrics.openNets, [])
assert.ok(result.copper.tracks.some((track) => track.id === "retained"), "incoming editable copper must survive")
assert.ok(result.copper.tracks.some((track) => track.net === "A"), "worker additions must be returned")

const partial = await createEasyEdaWasmBackend({
  async engine() { return { progress: 1, routabitity: 0.4, traces: [], vias: [] } },
}).route(request)
assert.equal(partial.status, "partial")
assert.equal(partial.metrics.openNetCount, 1)
assert.ok(partial.diagnostics.some((item) => item.code === "EASYEDA_WASM_PARTIAL_ROUTABILITY"))

const failed = await createEasyEdaWasmBackend({
  async engine() { throw new Error("worker fixture failed") },
}).route(request)
assert.equal(failed.status, "partial", "a worker exception must retain a partial checkpoint")
assert.deepEqual(failed.copper, board.copper.editable)
assert.ok(failed.diagnostics.some((item) => (
  item.code === "EASYEDA_WASM_ROUTE_FAILED" && item.details === "worker fixture failed"
)))
assert.deepEqual(failed.metrics.openNets, ["A"])

for (const groundName of ["GND", "/GND"]) {
  const groundBoard = {
    ...board,
    nets: board.nets.map((net) => net.name === "GND" ? { name: groundName } : net),
    pads: board.pads.map((pad) => pad.net === "GND" ? { ...pad, net: groundName } : pad),
  }
  const groundProgram = { ...baseProgram, onlyNets: [groundName] }
  const groundRequest = {
    board: groundBoard, program: groundProgram, rules: groundBoard.rules,
    plan: resolveRoutePlan(groundBoard, groundProgram, groundBoard.rules),
  }
  const groundResult = await createEasyEdaWasmBackend({
    async engine(input) {
      assert.deepEqual(input.nets.filter((net) => net.routing).map((net) => net.net), [groundName])
      return { progress: 1, routabitity: 0, traces: [], vias: [] }
    },
  }).route(groundRequest)
  assert.equal(groundResult.status, "partial")
  assert.equal(groundResult.metrics.openNetCount, 1, "unrouted ground must be counted in WASM's partial estimate")
  assert.deepEqual(groundResult.metrics.details.routeNets, [groundName])
}

const assets = bundledEasyEdaWasmAssets()
assert.ok(existsSync(assets.workerPath), assets.workerPath)
assert.ok(existsSync(assets.wasmPath), assets.wasmPath)

const inheritedModuleModeSmoke = resolve("tests/e2e/no_kicad/easyeda_wasm.mjs")
const inheritedModuleMode = spawnSync(process.execPath, [
  "--input-type=module",
  "--eval",
  `await import(${JSON.stringify(pathToFileURL(inheritedModuleModeSmoke).href)})`,
], { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 })
assert.equal(inheritedModuleMode.status, 0,
  `bundled worker must not inherit --input-type=module:\n${inheritedModuleMode.stderr}\n${inheritedModuleMode.stdout}`)

// A bare NPTH tooling hole: 0.2 mm copper dot, 1.152 mm drill, on the straight
// path of net A. The drill must be an all-layer obstacle with the net clearance.
const npthBoard = {
  ...board,
  nets: [{ name: "A" }],
  components: [],
  pads: [
    ...[3, 17].map((x, index) => ({
      id: `J${index}:1`, component: `J${index}`, number: "1", net: "A",
      at: { x, y: 5 }, rotationDeg: 0, layers: ["TOP"], shape: { kind: "circle", diameterMm: 1 },
    })),
    {
      id: "H1:1", component: "H1", number: "TOOL", at: { x: 10, y: 5 }, rotationDeg: 0,
      layers: ["TOP", "BOTTOM"], shape: { kind: "circle", diameterMm: 0.2 },
      hole: { shape: "round", diameterMm: 1.152, plated: false },
    },
  ],
  copper: { fixed: emptyCopper, editable: emptyCopper },
}
npthBoard.components = npthBoard.pads.map((pad) => ({
  designator: pad.component, at: pad.at, rotationDeg: 0, side: "top",
}))
const npthRequest = {
  board: npthBoard, program: baseProgram, rules: npthBoard.rules,
  plan: resolveRoutePlan(npthBoard, baseProgram, npthBoard.rules),
  signal: AbortSignal.timeout(15000),
}
const holeRadius = 1.152 / 2
const distanceToSegment = (point, start, end) => {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy)
}

let npthInput
await createEasyEdaWasmBackend({
  async engine(input) {
    npthInput = input
    return { progress: 1, routabitity: 1, traces: [], vias: [] }
  },
}).route(npthRequest)
// Board centre (10, 5) is the router origin, so the drill is centred at [0, 0].
const holeRegions = npthInput.prohibitedRegions.filter((region) => (
  region.path.every((point) => Math.hypot(point[0], point[1]) >= holeRadius - 1e-9)
  && region.path.every((point) => Math.hypot(point[0], point[1]) <= holeRadius * 1.01)
))
assert.equal(holeRegions.length, 1, "an NPTH drill must reach the worker as a prohibited region")
assert.deepEqual(holeRegions[0].layers, [1, 2], "an NPTH drill blocks every copper layer")
// A plated or absent drill adds nothing beyond the pad copper region; an NPTH
// pad on a routed net stays reachable for that net.
for (const [change, regions] of [
  [{ hole: { shape: "round", diameterMm: 1.152, plated: true } }, 1],
  [{ hole: undefined }, 1],
  [{ net: "A" }, 0],
]) {
  const other = structuredClone(npthBoard)
  Object.assign(other.pads[2], change)
  let otherInput
  await createEasyEdaWasmBackend({
    async engine(input) {
      otherInput = input
      return { progress: 1, routabitity: 1, traces: [], vias: [] }
    },
  }).route({ ...npthRequest, board: other, plan: resolveRoutePlan(other, baseProgram, other.rules) })
  assert.equal(otherInput.prohibitedRegions.length, regions, JSON.stringify(change))
}

const npthRoute = await createEasyEdaWasmBackend({
  engine: createEasyEdaWasmWorkerEngine(bundledEasyEdaWasmAssets()),
}).route(npthRequest)
assert.equal(npthRoute.status, "complete", JSON.stringify(npthRoute.diagnostics))
const npthTracks = npthRoute.copper.tracks.filter((track) => track.net === "A")
assert.ok(npthTracks.length, "net A must be routed")
for (const track of npthTracks) for (let index = 1; index < track.points.length; index += 1) {
  const distance = distanceToSegment(npthBoard.pads[2].at, track.points[index - 1], track.points[index])
  assert.ok(distance >= holeRadius + values.clearanceMm + track.widthMm / 2 - 1e-6,
    `track centre line ${distance.toFixed(3)} mm from the NPTH drill centre`)
}

console.log("EasyEDA WASM backend contract: ok")

const noWork = await createEasyEdaWasmBackend({async engine(){return {progress:1,routabitity:null,traces:[],vias:[]}}}).route(request)
assert.equal(noWork.status,'complete')
assert.equal(noWork.metrics.openNetCount,0)
