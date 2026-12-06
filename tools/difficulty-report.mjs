// Sample tee shots and solver scores for the three built-in courses.
// Writes docs/difficulty.md and prints the same table.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadLib, root } from "../tests/load-lib.mjs"

const SAMPLES = 2000

function mean(xs) {
  let s = 0
  for (let i = 0; i < xs.length; i++) s += xs[i]
  return s / xs.length
}

function pct(x) {
  return (x * 100).toFixed(1) + "%"
}

export function collect() {
  const E = loadLib("js/Engine.js")
  const Courses = loadLib("js/Courses.js")
  const { makeSearch } = loadLib("tools/search.js")
  const search = makeSearch(E)
  const courses = Courses.builtins()
  const rows = []
  for (let c = 0; c < courses.length; c++) {
    const course = courses[c]
    for (let i = 0; i < course.holes.length; i++) {
      const hole = course.holes[i]
      const wind = E.seededWind(hole, course.windForward, E.holeWindSeed(course.id, i, 1))
      const sample = search.sampleTee(hole, wind, SAMPLES, E.mulberry32(E.holeWindSeed(course.id, i, 99)))
      const calm = search.solveHole(hole, { angle: 0, mph: 0 }, hole.par + 3)
      const blown = search.solveHole(hole, wind, hole.par + 3)
      const best = typeof calm === "number" && typeof blown === "number" ? Math.max(calm, blown) : null
      rows.push({
        courseId: course.id,
        course: course.name,
        index: i,
        hole: i + 1,
        name: hole.name,
        par: hole.par,
        showpiece: !!hole.showpiece,
        reachable: E.reachable(hole),
        calm: calm,
        wind: blown,
        best: best,
        holeOut: sample.holeOut,
        green: sample.green,
        hazard: sample.hazard
      })
    }
  }
  return { samples: SAMPLES, rows: rows }
}

export function toMarkdown(report) {
  const lines = [
    "# Difficulty",
    "",
    "Hyprlinks is the first built-in course. The Tiling Links and Dotfile Dunes are the other two.",
    "",
    "Best strokes is the max of a calm solve and a seeded-wind solve. Hole-in-one, green, and hazard percentages are " + report.samples + " seeded tee shots.",
    "",
    "| course | hole | name | par | best strokes | hole-in-one % | green % | hazard % |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |"
  ]
  for (let i = 0; i < report.rows.length; i++) {
    const r = report.rows[i]
    lines.push(
      "| " + r.course + " | " + r.hole + " | " + r.name + " | " + r.par + " | " +
      (typeof r.best === "number" ? r.best : "—") + " | " + pct(r.holeOut) + " | " +
      pct(r.green) + " | " + pct(r.hazard) + " |"
    )
  }
  lines.push("")
  return lines.join("\n")
}

export function check(report) {
  const fails = []
  const byId = {}
  for (let i = 0; i < report.rows.length; i++) {
    const r = report.rows[i]
    const label = r.courseId + " " + r.hole + " " + r.name
    if (!r.reachable) fails.push(label + " unreachable")
    if (typeof r.best !== "number") fails.push(label + " best is " + r.best + " calm " + r.calm + " wind " + r.wind)
    else if (r.best > r.par) fails.push(label + " best " + r.best + " > par " + r.par)
    const cap = r.showpiece ? 0.1 : 0.03
    if (!(r.holeOut <= cap)) fails.push(label + " hole-in-one " + r.holeOut + " > " + cap)
    if (!byId[r.courseId]) byId[r.courseId] = []
    byId[r.courseId].push(r)
  }
  const ids = Object.keys(byId)
  for (let i = 0; i < ids.length; i++) {
    const rows = byId[ids[i]]
    if (rows.length < 9) {
      fails.push(ids[i] + " has " + rows.length + " holes")
      continue
    }
    const earlyG = mean(rows.slice(0, 3).map((r) => r.green))
    const lateG = mean(rows.slice(6, 9).map((r) => r.green))
    if (!(lateG < earlyG)) fails.push(ids[i] + " green holes 7-9 " + lateG + " not < holes 1-3 " + earlyG)
  }
  for (const id of ["builtin-hyprlinks", "builtin-tiling", "builtin-dunes"]) {
    const rows = byId[id] || []
    if (rows.length < 9) continue
    const early = mean(rows.slice(0, 3).map((r) => r.best / r.par))
    const late = mean(rows.slice(6, 9).map((r) => r.best / r.par))
    if (!(late > early)) fails.push(id + " best/par holes 7-9 " + late + " not > holes 1-3 " + early)
  }
  const dunes = byId["builtin-dunes"] || []
  const tiling = byId["builtin-tiling"] || []
  if (dunes.length && tiling.length) {
    const hD = mean(dunes.map((r) => r.hazard))
    const hT = mean(tiling.map((r) => r.hazard))
    const gD = mean(dunes.map((r) => r.green))
    const gT = mean(tiling.map((r) => r.green))
    if (!(hD > hT)) fails.push("dunes hazard " + hD + " not > tiling " + hT)
    if (!(gD < gT)) fails.push("dunes green " + gD + " not < tiling " + gT)
  } else {
    fails.push("missing dunes or tiling rows")
  }
  return fails
}

export function writeReport(markdown) {
  const file = path.join(root, "docs", "difficulty.md")
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let extra = ""
  if (fs.existsSync(file)) {
    const prev = fs.readFileSync(file, "utf8")
    const at = prev.indexOf("## Weather\n")
    if (at >= 0) extra = prev.slice(at)
  }
  const body = markdown.endsWith("\n") ? markdown : markdown + "\n"
  fs.writeFileSync(file, extra ? body + extra : body)
  return file
}

export function main() {
  const report = collect()
  const markdown = toMarkdown(report)
  const file = writeReport(markdown)
  process.stdout.write(markdown)
  const written = fs.readFileSync(file, "utf8")
  const at = written.indexOf("## Weather\n")
  const head = at >= 0 ? written.slice(0, at) : written
  if (head !== markdown) {
    console.error("FAIL difficulty file mismatch")
    return 1
  }
  const fails = check(report)
  if (fails.length) {
    for (let i = 0; i < fails.length; i++) console.error("FAIL " + fails[i])
    console.error("FAIL difficulty " + fails.length)
    return 1
  }
  console.log("PASS difficulty " + report.rows.length + " holes")
  return 0
}

const self = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  process.exit(main())
}
