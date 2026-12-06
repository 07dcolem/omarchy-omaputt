// Bests, practice, course export, and celebrations. Physics stays untouched.
import { loadLib } from "./load-lib.mjs"

const E = loadLib("js/Engine.js")
const Course = loadLib("js/Course.js")
const Courses = loadLib("js/Courses.js")
const Rules = loadLib("js/Rules.js")
const Session = loadLib("js/Session.js")

const api = Session.bind({ engine: E, course: Course, rules: Rules, courses: Courses })

let failed = 0
function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

if (Rules.strokeLabel(1) !== "1 stroke") fail("singular " + Rules.strokeLabel(1))
if (Rules.strokeLabel(0) !== "0 strokes") fail("zero " + Rules.strokeLabel(0))
if (Rules.strokeLabel(2) !== "2 strokes") fail("plural " + Rules.strokeLabel(2))
if (Rules.strokeLabel(1).indexOf("1 strokes") >= 0) fail("singular pluralized")

function round2(n) {
  return Math.round(n * 100) / 100
}

function finish(w, strokes) {
  w.sim.phase = "sunk"
  w.sim.strokes = strokes
  w.overlay = "hole"
  w.holeShown = true
  api.advance(w)
}

function holeOut(w, strokes) {
  w.sim.phase = "sunk"
  w.sim.strokes = strokes
  w.sinkT = 0
  w.holeShown = false
  w.overlay = ""
  w.cheer = null
  w.cheerBits = []
  w.particles = []
  w.sfx = []
  // The sim clock rejects a step of 0.25 or more, so the sink lands across short ticks.
  api.tick(w, 0.2)
  api.tick(w, 0.2)
  api.tick(w, 0.2)
}

function sameCourse(src, parsed) {
  if (parsed.name !== src.name || parsed.author !== src.author) return "name"
  if (!parsed.holes || parsed.holes.length !== src.holes.length) return "count"
  for (let i = 0; i < src.holes.length; i++) {
    const a = src.holes[i]
    const b = parsed.holes[i]
    if (b.par !== a.par || b.cols !== a.cols || b.rows !== a.rows) return "shape " + i
    if (b.surfaces.join("") !== a.surfaces.join("")) return "surfaces " + i
    if (b.heights.length !== a.heights.length) return "heights " + i
    for (let k = 0; k < a.heights.length; k++) {
      if (b.heights[k] !== round2(a.heights[k])) return "height " + i + " " + k
    }
    if (b.tee.x !== round2(a.tee.x) || b.tee.y !== round2(a.tee.y)) return "tee " + i
    if (b.cup.x !== round2(a.cup.x) || b.cup.y !== round2(a.cup.y)) return "cup " + i
  }
  return ""
}

const src = Courses.byId("builtin-hyprlinks")
const exported = Course.courseToJson(src)
const parsed = Course.parse(exported)
if (!parsed.ok) fail("export parse " + (parsed.error || ""))
else {
  const diff = sameCourse(src, parsed.course)
  if (diff) fail("export match " + diff)
  if (Course.courseToJson(parsed.course) !== exported) fail("export second pass")
}

const tiny = Course.parse(JSON.stringify({
  version: 1,
  name: "Night Shift",
  author: "You",
  holes: [{ name: "First", par: 3, map: ["......", ".T..C.", "......", "......"] }]
}))
if (!tiny.ok) fail("tiny parse")
else {
  const again = Course.parse(Course.courseToJson(tiny.course))
  if (!again.ok) fail("tiny reparse")
  else {
    const diff = sameCourse(tiny.course, again.course)
    if (diff) fail("tiny match " + diff)
  }
}

const migrated = api.create()
api.applyBest(migrated, {
  version: 1,
  best: {
    BAD: { total: 4, holes: { h1: 2 } },
    "ok-course": { total: 1500, holes: { h1: 2, nope: -3, good: 4 } },
    "builtin-hyprlinks": { total: 28, holes: { h1: 2, h2: 4 } }
  }
})
if (!migrated.savePending) fail("v1 did not mark save")
if (migrated.best.BAD) fail("bad id kept")
if (!migrated.best["ok-course"] || migrated.best["ok-course"].total !== null) fail("oversize total kept")
if (migrated.best["ok-course"].holes.nope !== undefined) fail("bad stroke kept")
if (migrated.best["ok-course"].holes.good !== 4 || migrated.best["ok-course"].holes.h1 !== 2) fail("good strokes dropped")
if (migrated.best["builtin-hyprlinks"].total !== 28 || migrated.best["builtin-hyprlinks"].holes.h2 !== 4) fail("v1 best dropped")
const packed = api.takeSave(migrated)
if (!packed || packed.best.version !== 2) fail("save version " + (packed && packed.best && packed.best.version))
if (packed.best.best["builtin-hyprlinks"].total !== 28) fail("saved total")
if (migrated.savePending) fail("takeSave left pending")
const reloaded = api.create()
api.applyBest(reloaded, packed.best)
if (reloaded.savePending) fail("v2 marked save")
if (reloaded.best["builtin-hyprlinks"].holes.h1 !== 2) fail("v2 holes")
const keep = api.create()
keep.best = { stay: { total: 1, holes: {} } }
api.applyBest(keep, { version: 3, best: {} })
api.applyBest(keep, { version: true, best: {} })
if (!keep.best.stay || keep.savePending) fail("bad version replaced bests")

const round = api.create()
round.settings.muted = true
api.startId(round, "builtin-hyprlinks", 1)
for (let i = 0; i < round.course.holes.length; i++) finish(round, i === 0 ? 3 : 4)
if (round.overlay !== "card") fail("round card " + round.overlay)
if (!round.marks.total || !round.marks.holes.h1) fail("first best unmarked")
const card = api.summary(round)
if (!card.cardFresh || !card.cardRows[0].fresh || !card.cardRows[8].fresh) fail("card marks")
if (card.cardRows[0].rel !== "+1" || card.cardRows[0].left.indexOf("par 2") < 0) fail("card row " + card.cardRows[0].rel)
if (round.best["builtin-hyprlinks"].total !== 3 + 4 * 8) fail("round total " + round.best["builtin-hyprlinks"].total)
if (card.cheer !== "New best") fail("best cheer " + card.cheer)
api.startId(round, "builtin-hyprlinks", 2)
if (round.marks.total || round.practice) fail("new round kept marks")
finish(round, 2)
if (!round.marks.holes.h1 || round.best["builtin-hyprlinks"].holes.h1 !== 2) fail("better hole")
for (let i = 1; i < round.course.holes.length; i++) finish(round, 5)
if (round.marks.total) fail("worse total marked")
if (round.best["builtin-hyprlinks"].total !== 35) fail("worse total wrote " + round.best["builtin-hyprlinks"].total)
if (round.overlay !== "card") fail("second card")

let seed = 0
for (let s = 1; s < 8000; s++) {
  const roll = E.rollHoleWeather("builtin-hyprlinks", 4, s)
  if (roll.penguins) { seed = s; break }
}
if (!seed) fail("no penguin seed")
const practice = api.create()
practice.settings.muted = true
practice.settings.weather = true
const before = JSON.stringify(practice.best)
api.startPractice(practice, "builtin-hyprlinks", 4, seed)
if (!practice.practice || practice.holeIndex !== 4) fail("practice start")
if (practice.weather.type !== "clear" || practice.weather.penguins || practice.weather.bad) fail("practice weather " + practice.weather.type)
if (practice.savePending) fail("practice start saved")
const rolled = E.rollHoleWeather("builtin-hyprlinks", 4, seed)
if (!rolled.penguins) fail("seed was clear")
api.restartHole(practice)
if (practice.weather.type !== "clear" || practice.weather.penguins || practice.holeIndex !== 4) fail("practice retry weather")
practice.sim.phase = "sunk"
practice.sim.strokes = 1
practice.overlay = "hole"
practice.holeShown = true
api.advance(practice)
if (JSON.stringify(practice.best) !== before) fail("practice wrote bests")
if (practice.scores.length !== 0 || practice.overlay === "card" || practice.savePending) fail("practice recorded")
if (!practice.practice || practice.screen !== "play") fail("practice ended")
holeOut(practice, 1)
if (!practice.cheer || practice.cheer.text !== "Hole in one") fail("practice ace " + (practice.cheer && practice.cheer.text))
if (practice.marks.total || JSON.stringify(practice.best) !== before) fail("practice ace claimed a best")
api.leavePractice(practice)
if (practice.screen !== "picker" || practice.practice || practice.overlay === "card") fail("leave practice")
if (JSON.stringify(practice.best) !== before || practice.savePending) fail("leave wrote scores")

const cheer = api.create()
cheer.settings.muted = false
cheer.reduceMotion = false
api.startId(cheer, "builtin-hyprlinks", 1)
holeOut(cheer, 1)
if (!cheer.cheer || cheer.cheer.text !== "Hole in one") fail("ace " + (cheer.cheer && cheer.cheer.text))
if (cheer.sfx.indexOf("cheer") < 0) fail("ace sound")
if (!cheer.cheerBits.length) fail("ace bits")
if (!cheer.particles.some(function (bit) { return bit.kind === "confetti" })) fail("ace spray")
const from = cheer.holeIndex
api.advance(cheer)
if (cheer.holeIndex !== from + 1) fail("ace blocked advance")
if (cheer.overlay === "hole") fail("ace held the card")

const eagle = api.create()
eagle.settings.muted = false
api.startId(eagle, "builtin-hyprlinks", 1)
eagle.holeIndex = 6
api.placeBall(eagle, false)
holeOut(eagle, 2)
if (!eagle.cheer || eagle.cheer.text !== "Eagle") fail("eagle " + (eagle.cheer && eagle.cheer.text))
api.advance(eagle)
if (eagle.holeIndex !== 7) fail("eagle blocked advance")

const birdie = api.create()
birdie.settings.muted = false
api.startId(birdie, "builtin-hyprlinks", 1)
birdie.holeIndex = 6
api.placeBall(birdie, false)
holeOut(birdie, 3)
if (birdie.cheer) fail("birdie cheered " + birdie.cheer.text)
if (birdie.sfx.indexOf("cheer") >= 0) fail("birdie sound")
api.advance(birdie)
if (birdie.holeIndex !== 7) fail("birdie blocked advance")

const alba = api.create()
alba.settings.muted = false
api.startId(alba, "builtin-hyprlinks", 1)
alba.holeIndex = 6
alba.course.holes[6].par = 5
api.placeBall(alba, false)
holeOut(alba, 2)
if (!alba.cheer || alba.cheer.text !== "Albatross") fail("albatross " + (alba.cheer && alba.cheer.text))

const quiet = api.create()
quiet.settings.muted = true
quiet.reduceMotion = false
api.startId(quiet, "builtin-hyprlinks", 1)
holeOut(quiet, 1)
if (!quiet.cheer || quiet.cheer.text !== "Hole in one") fail("muted banner")
if (quiet.sfx.indexOf("cheer") >= 0) fail("muted sound")
api.advance(quiet)
if (quiet.holeIndex !== 1) fail("muted blocked advance")

const still = api.create()
still.settings.muted = false
still.reduceMotion = true
api.startId(still, "builtin-hyprlinks", 1)
const bitsBefore = still.particles.length
holeOut(still, 1)
if (!still.cheer || still.cheer.text !== "Hole in one") fail("still banner")
if (still.cheerBits.length) fail("still bits")
if (still.particles.length !== bitsBefore) fail("still spray")
if (still.sfx.indexOf("cheer") < 0) fail("still sound")
api.tick(still, 0.2)
if (still.cheerBits.length || still.particles.length !== bitsBefore) fail("still grew")
if (!still.cheer || still.cheer.t <= 0) fail("still banner expired early")
api.advance(still)
if (still.holeIndex !== 1) fail("still blocked advance")

if (failed) {
  console.error("FAIL records " + failed)
  process.exit(1)
}
console.log("PASS records")
