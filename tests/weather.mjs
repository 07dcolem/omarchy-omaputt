// Per-hole weather: roll rates, clear-day identity, bounded deltas, settings, solvability.
import fs from "node:fs"
import path from "node:path"
import { loadLib, root } from "./load-lib.mjs"

const E = loadLib("js/Engine.js")
const Courses = loadLib("js/Courses.js")
const Course = loadLib("js/Course.js")
const Rules = loadLib("js/Rules.js")
const Session = loadLib("js/Session.js")
const { makeSearch } = loadLib("tools/search.js")
const search = makeSearch(E)
const api = Session.bind({ engine: E, course: Course, rules: Rules, courses: Courses })

let failed = 0
function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

if (Math.abs(E.BAD_RATE - 1 / 14) > 1e-12) fail("BAD_RATE " + E.BAD_RATE)
if (Math.abs(E.PENGUIN_RATE - 1 / 50) > 1e-12) fail("PENGUIN_RATE " + E.PENGUIN_RATE)
if (E.RAIN_FRIC !== 1.04) fail("RAIN_FRIC " + E.RAIN_FRIC)
if (E.GUST_FRAC !== 0.10) fail("GUST_FRAC " + E.GUST_FRAC)
if (E.GUSTY_SCALE !== 1.05) fail("GUSTY_SCALE " + E.GUSTY_SCALE)
if (E.GUSTY_ADD !== 0.5) fail("GUSTY_ADD " + E.GUSTY_ADD)
if (!(E.MPH_CAP >= 12 && E.MPH_CAP <= 18)) fail("MPH_CAP " + E.MPH_CAP)

const N = 50000
let bad = 0
let penguins = 0
let both = 0
const counts = { clear: 0, rain: 0, storm: 0, gusty: 0, fog: 0, penguins: 0 }
for (let i = 0; i < N; i++) {
  const roll = E.rollHoleWeather("builtin-hyprlinks", i % 9, (i * 17 + 3) >>> 0)
  if (roll.bad) bad++
  if (roll.penguins) penguins++
  if (roll.bad && roll.penguins) {
    both++
    if (roll.type !== "penguins") fail("both hit resolved " + roll.type)
  }
  if (roll.penguins && roll.type !== "penguins") fail("penguin type " + roll.type)
  if (!roll.penguins && roll.type !== roll.kind) fail("kind " + roll.kind + " type " + roll.type)
  counts[roll.type] = (counts[roll.type] || 0) + 1
  const again = E.rollHoleWeather("builtin-hyprlinks", i % 9, (i * 17 + 3) >>> 0)
  if (again.type !== roll.type || again.bad !== roll.bad || again.penguins !== roll.penguins)
    fail("roll not stable")
}
const badRate = bad / N
const penRate = penguins / N
const tol = 0.0045
if (Math.abs(badRate - 1 / 14) > tol) fail("bad rate " + badRate)
if (Math.abs(penRate - 1 / 50) > tol) fail("penguin rate " + penRate)
for (const name of ["rain", "storm", "gusty", "fog"]) {
  if (!(counts[name] > 0)) fail("missing " + name)
}
if (!(both > 0)) fail("no overlap in " + N + " rolls")
console.log("rates bad " + badRate.toFixed(4) + " penguins " + penRate.toFixed(4) + " both " + both + " " + JSON.stringify(counts))

const course = Courses.builtins()[0]
const hole = course.holes[0]
const wind = { angle: 0.35, mph: 8 }
const angle = 1.2
const power = 0.42
const clearShot = E.playShot(hole, hole.tee.x, hole.tee.y, angle, power, wind, E.STEP)
const clearHash = E.fnv(clearShot.pts)
for (const type of ["clear", "fog", "penguins"]) {
  const shot = E.playShot(hole, hole.tee.x, hole.tee.y, angle, power, wind, E.STEP, { type: type, phase: 1.2, seed: 9 }, 0.4)
  if (E.fnv(shot.pts) !== clearHash) fail(type + " hash " + E.fnv(shot.pts) + " != " + clearHash)
}
const bare = E.playShot(hole, hole.tee.x, hole.tee.y, angle, power, wind, E.STEP)
if (E.fnv(bare.pts) !== clearHash) fail("bare hash changed")

function pathLen(shot) {
  let d = 0
  const pts = shot.pts
  for (let i = 2; i < pts.length; i += 2)
    d += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])
  return d
}
const rainShot = E.playShot(hole, hole.tee.x, hole.tee.y, angle, power, wind, E.STEP, { type: "rain", phase: 0.4, seed: 3 }, 0)
if (!clearShot.result || !clearShot.result.rest || !rainShot.result || !rainShot.result.rest)
  fail("rain compare did not rest")
else if (!(pathLen(rainShot) < pathLen(clearShot) - 0.01))
  fail("rain path " + pathLen(rainShot) + " vs clear " + pathLen(clearShot))
else if (!(rainShot.pts.length < clearShot.pts.length))
  fail("rain steps " + rainShot.pts.length + " vs " + clearShot.pts.length)

function span(type, mph) {
  const weather = { type: type, phase: 0.8, seed: 4 }
  const base = E.gustBase(mph, type)
  let lo = 99
  let hi = -1
  for (let t = 0; t <= 12; t += 0.02) {
    const live = E.liveWind({ angle: 0.2, mph: mph }, weather, t)
    if (live.mph < lo) lo = live.mph
    if (live.mph > hi) hi = live.mph
    if (live.angle !== 0.2) fail(type + " angle changed")
  }
  const floor = base * (1 - E.GUST_FRAC) - 1e-6
  const cap = Math.min(E.MPH_CAP, base * (1 + E.GUST_FRAC)) + 1e-6
  if (lo < -1e-9 || lo < floor) fail(type + " low " + lo + " floor " + floor)
  if (hi > E.MPH_CAP + 1e-9 || hi > cap) fail(type + " high " + hi + " cap " + cap)
  return { lo: lo, hi: hi, base: base }
}
const stormSpan = span("storm", 8)
const gustySpan = span("gusty", 8)
if (!(gustySpan.base > 8)) fail("gusty base " + gustySpan.base)
const rainLive = E.liveWind(wind, { type: "rain", phase: 1 }, 3)
if (rainLive.mph !== wind.mph || rainLive.angle !== wind.angle) fail("rain wind changed")
const stormShot = E.playShot(hole, hole.tee.x, hole.tee.y, angle, power, wind, E.STEP, { type: "storm", phase: 0.8, seed: 4 }, 0)
if (E.fnv(stormShot.pts) === clearHash) fail("storm matched clear")
console.log("storm mph " + stormSpan.lo.toFixed(2) + ".." + stormSpan.hi.toFixed(2) + " gusty base " + gustySpan.base.toFixed(2) + " " + gustySpan.lo.toFixed(2) + ".." + gustySpan.hi.toFixed(2))

const world = api.create()
if (world.settings.weather !== true) fail("default weather off")
api.applySettings(world, { version: 1, muted: false, extra: "ignore-me", weather: "yes" })
if (world.settings.weather !== true) fail("unknown weather key changed default")
if (world.settings.muted !== false) fail("muted not applied")
api.applySettings(world, { version: 1, weather: false })
if (world.settings.weather !== false) fail("weather false not applied")
let penguinSeed = 0
let overlapSeed = 0
for (let s = 1; s < 8000; s++) {
  const roll = E.rollHoleWeather(course.id, 0, s)
  if (!penguinSeed && roll.type === "penguins") penguinSeed = s
  if (!overlapSeed && roll.bad && roll.penguins) overlapSeed = s
  if (penguinSeed && overlapSeed) break
}
if (!penguinSeed || !overlapSeed) fail("no penguin seed in range")
api.startCourse(world, course, penguinSeed)
let sum = api.summary(world)
if (sum.weather !== "clear") fail("off still " + sum.weather)
api.toggleWeather(world)
sum = api.summary(world)
if (sum.weather !== "penguins" || sum.weatherLabel !== "Raining penguins")
  fail("penguin hud " + sum.weather + " " + sum.weatherLabel)
const savedOn = api.takeSave(world)
if (!savedOn || savedOn.settings.weather !== true) fail("save weather on")
api.toggleWeather(world)
sum = api.summary(world)
if (sum.weather !== "clear" || sum.weatherLabel !== "") fail("toggle off " + sum.weather)
const savedOff = api.takeSave(world)
if (!savedOff || savedOff.settings.weather !== false) fail("save weather off")
const again = api.create()
api.applySettings(again, savedOff.settings)
if (again.settings.weather !== false) fail("reload weather")
api.applySettings(again, { version: 1, muted: true })
if (again.settings.weather !== false) fail("partial settings cleared weather")
api.startCourse(again, course, overlapSeed)
if (api.summary(again).weather !== "clear") fail("overlap still visible while off")
again.settings.weather = true
api.toggleWeather(again)
api.toggleWeather(again)
if (api.summary(again).weather !== "penguins") fail("overlap did not prefer penguins")

const types = ["rain", "storm", "gusty", "fog", "penguins"]
const courses = Courses.builtins()
const shots = 160
const agg = {}
for (let t = 0; t < types.length; t++) agg[types[t]] = { solved: 0, holes: 0, best: 0, green: 0, hazard: 0, bestN: 0 }
let unsolved = 0
for (let c = 0; c < courses.length; c++) {
  const pack = courses[c]
  for (let i = 0; i < pack.holes.length; i++) {
    const h = pack.holes[i]
    const seeded = E.seededWind(h, pack.windForward, E.holeWindSeed(pack.id, i, 1))
    const roll = E.rollHoleWeather(pack.id, i, 1)
    const clearN = search.solveHole(h, seeded, h.par + 3)
    const rngSeed = E.holeWindSeed(pack.id, i, 99)
    const clearSample = search.sampleTee(h, seeded, shots, E.mulberry32(rngSeed))
    if (typeof clearN !== "number") fail(pack.id + " " + i + " clear solve " + clearN)
    for (let t = 0; t < types.length; t++) {
      const type = types[t]
      const weather = { type: type, phase: roll.phase, seed: roll.seed }
      const n = search.solveHole(h, seeded, h.par + 3, null, weather)
      agg[type].holes++
      if (typeof n !== "number" || n > h.par + 3) {
        unsolved++
        fail(pack.id + " " + i + " " + h.name + " " + type + " " + n)
        continue
      }
      agg[type].solved++
      if (typeof clearN === "number") {
        agg[type].best += n - clearN
        agg[type].bestN++
      }
      if (type === "fog" || type === "penguins") {
        const a = E.playShot(h, h.tee.x, h.tee.y, 0.4, 0.55, seeded, E.STEP)
        const b = E.playShot(h, h.tee.x, h.tee.y, 0.4, 0.55, seeded, E.STEP, weather, 0)
        if (E.fnv(a.pts) !== E.fnv(b.pts)) fail(pack.id + " " + i + " " + type + " physics")
        continue
      }
      const sample = search.sampleTee(h, seeded, shots, E.mulberry32(rngSeed), weather)
      agg[type].green += sample.green - clearSample.green
      agg[type].hazard += sample.hazard - clearSample.hazard
    }
  }
}

function pct(x) {
  const n = x * 100
  const sign = n > 0 ? "+" : ""
  return sign + n.toFixed(1) + " pp"
}
function num(x) {
  const sign = x > 0 ? "+" : ""
  return sign + x.toFixed(2)
}
const lines = [
  "## Weather",
  "",
  "Same seeded wind as the table above, with each condition forced. Best strokes is a solve within par+3. Green and hazard deltas are " + shots + " tee shots against that clear wind. Fog and raining penguins use clear-day physics, so those deltas are zero. Rain multiplies rolling friction by " + E.RAIN_FRIC + ". Storm gusts within ±" + Math.round(E.GUST_FRAC * 100) + "% of the seeded speed, capped at " + E.MPH_CAP + " mph. Gusty raises the base to min(" + E.MPH_CAP + ", speed × " + E.GUSTY_SCALE + " + " + E.GUSTY_ADD + ") and then uses the same gust.",
  "",
  "| condition | solved | mean best Δ | mean green Δ | mean hazard Δ |",
  "| --- | --- | --- | --- | --- |"
]
for (let t = 0; t < types.length; t++) {
  const type = types[t]
  const row = agg[type]
  const label = type === "penguins" ? "raining penguins" : type
  const best = row.bestN ? num(row.best / row.bestN) : "—"
  let green = "0.0 pp"
  let hazard = "0.0 pp"
  if (type !== "fog" && type !== "penguins" && row.holes) {
    green = pct(row.green / row.holes)
    hazard = pct(row.hazard / row.holes)
  }
  lines.push("| " + label + " | " + row.solved + "/" + row.holes + " | " + best + " | " + green + " | " + hazard + " |")
  console.log(label + " solved " + row.solved + "/" + row.holes + " best " + best + " green " + green + " hazard " + hazard)
}
lines.push("")
const file = path.join(root, "docs", "difficulty.md")
let doc = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "# Difficulty\n\n"
const mark = doc.indexOf("## Weather\n")
if (mark >= 0) doc = doc.slice(0, mark)
if (!doc.endsWith("\n")) doc += "\n"
fs.writeFileSync(file, doc + lines.join("\n"))

if (failed) {
  console.error("FAIL weather " + failed)
  process.exit(1)
}
console.log("PASS weather")
