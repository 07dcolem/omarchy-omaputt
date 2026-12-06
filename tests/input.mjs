// Input never dies. Rapid overlay toggles, Esc, Back, and Resume at random
// moments must always leave the course playable: aim state with no overlay,
// or a card that offers the way forward. Physics stays untouched.
import { loadLib } from "./load-lib.mjs"

const E = loadLib("js/Engine.js")
const Course = loadLib("js/Course.js")
const Courses = loadLib("js/Courses.js")
const Rules = loadLib("js/Rules.js")
const Session = loadLib("js/Session.js")
const Motion = loadLib("js/Motion.js")
const Intro = loadLib("js/Intro.js")

const api = Session.bind({ engine: E, course: Course, rules: Rules, courses: Courses, motion: Motion, intro: Intro })

let failed = 0
function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

// A dead course: on the play screen, no overlay, no transition, and nothing
// the player can do. Aim, rolling, and hazard all lead somewhere; a sunk ball
// with no card does not. An intro that can no longer advance (bad duration,
// or still up more than one 16 ms tick past its duration) is dead too.
function dead(w) {
  if (w.intro) {
    const dur = w.intro.dur
    const elapsed = Number(w.intro.elapsed) || 0
    if (!(typeof dur === "number" && isFinite(dur) && dur > 0) || elapsed > dur + 16) return "intro stuck"
  }
  if (w.screen !== "play") return ""
  if (w.overlay) return ""
  if (w.transition) return ""
  if (w.sim.phase === "sunk" && w.holeShown) return "sunk ball with no card"
  return ""
}

function sink(w, strokes) {
  w.sim.phase = "sunk"
  w.sim.strokes = strokes
  w.sinkT = 0
  w.holeShown = false
  w.overlay = ""
  for (let i = 0; i < 4; i++) api.tick(w, 0.2)
}

function fresh(seed) {
  const w = api.create()
  api.startId(w, "builtin-hyprlinks", seed)
  w.settings = w.settings || {}
  return w
}

// 1. The plain repro: sink, then every way of closing the card.
{
  const w = fresh(1)
  sink(w, 2)
  if (w.overlay !== "hole") fail("hole card did not open, overlay=" + w.overlay)
  api.closeOverlay(w)
  api.tick(w, 0.016)
  if (dead(w)) fail("Esc on the hole card left a " + dead(w))
  if (w.overlay !== "hole") fail("hole card gone after Esc, overlay=" + w.overlay)
  api.setOverlay(w, "card")
  api.closeOverlay(w)
  api.tick(w, 0.016)
  if (dead(w)) fail("Scorecard then Back left a " + dead(w))
  api.setOverlay(w, "help")
  api.setOverlay(w, "")
  api.tick(w, 0.016)
  if (dead(w)) fail("help toggle left a " + dead(w))
  api.setOverlay(w, "pause")
  api.closeOverlay(w)
  api.tick(w, 0.016)
  if (dead(w)) fail("pause then Resume left a " + dead(w))
  api.advance(w)
  if (w.holeIndex !== 1) fail("Next hole did not advance, index=" + w.holeIndex)
}


// 1b. A finished course: the end card's Esc goes to the main menu, and no
// path leaves the last hole without a menu.
{
  const w = fresh(3)
  const last = w.course.holes.length - 1
  w.holeIndex = last
  api.restartHole(w)
  sink(w, 3)
  if (w.overlay !== "hole") fail("last hole card did not open, overlay=" + w.overlay)
  api.advance(w)
  if (w.overlay !== "card" || !w.finished) fail("course end card missing, overlay=" + w.overlay + " finished=" + w.finished)
  api.closeOverlay(w)
  if (w.overlay !== "pause") fail("Esc on the end card did not open the main menu, overlay=" + w.overlay)
  if (dead(w)) fail("end card Esc left a " + dead(w))
  if (api.closeOverlay(w) || w.overlay !== "pause") fail("main menu dismissed on a finished course, overlay=" + w.overlay)
  for (const name of ["", "help", "settings", "card", "records"]) {
    api.setOverlay(w, name)
    api.setOverlay(w, "")
    api.tick(w, 0.016)
    if (dead(w)) fail("finished course, set " + JSON.stringify(name) + " left a " + dead(w))
    if (!w.overlay) fail("finished course shows no menu after " + JSON.stringify(name))
  }
  // Direct clears, as a bug elsewhere might do, are caught by tick.
  w.overlay = ""
  api.tick(w, 0.016)
  if (w.overlay !== "pause") fail("tick guard did not show the main menu, overlay=" + w.overlay)
  // Retry hole is a way out and returns to aim.
  api.restartHole(w)
  if (w.sim.phase !== "aim" || w.finished) fail("retry after the end did not return to aim")
}

// 1c. Practice and celebration flows land on a menu, never a dead hole.
{
  const w = fresh(4)
  api.startPractice(w, w.course.id, 0)
  sink(w, 1)
  if (w.overlay !== "hole") fail("practice hole card missing, overlay=" + w.overlay)
  api.closeOverlay(w)
  api.tick(w, 0.016)
  if (dead(w) || w.overlay !== "hole") fail("practice Esc left overlay=" + w.overlay)
  w.overlay = ""
  api.tick(w, 0.016)
  if (dead(w)) fail("practice tick guard failed")
  api.leavePractice(w)
  const c = fresh(5)
  sink(c, 1)
  if (!c.cheer) fail("hole in one did not cheer")
  api.closeOverlay(c)
  c.overlay = ""
  api.tick(c, 0.016)
  if (dead(c)) fail("celebration left a " + dead(c))
}

// 2. Stress: random ops, check after every one, then finish a hole.
const names = ["pause", "help", "settings", "card", "records", "", "hole"]
for (const seed of [1, 7, 42, 2026, 99991]) {
  const r = rng(seed)
  const w = fresh(seed)
  for (let n = 0; n < 400; n++) {
    const pick = r()
    let op = ""
    if (pick < 0.2) { op = "close"; api.closeOverlay(w) }
    else if (pick < 0.45) { op = "set"; api.setOverlay(w, names[Math.floor(r() * names.length)]) }
    else if (pick < 0.55) { op = "advance"; api.advance(w) }
    else if (pick < 0.62) { op = "retry"; api.restartHole(w) }
    else if (pick < 0.68) { op = "sink"; if (w.screen === "play" && !w.overlay && w.sim.phase === "aim") sink(w, 1 + Math.floor(r() * 5)) }
    else if (pick < 0.72) { op = "terrain"; api.toggleTerrain(w) }
    else { op = "tick"; const k = 1 + Math.floor(r() * 30); for (let i = 0; i < k; i++) api.tick(w, 0.016) }
    api.tick(w, 0.016)
    const why = dead(w)
    if (why) {
      fail("seed " + seed + " step " + n + " after " + op + ": " + why)
      break
    }
    if (w.screen !== "play") api.startId(w, "builtin-hyprlinks", seed)
  }
  // Drain transitions, close everything, and prove input reaches the course.
  for (let i = 0; i < 200; i++) api.tick(w, 0.016)
  for (let i = 0; i < 6 && w.overlay && w.overlay !== "hole"; i++) api.closeOverlay(w)
  for (let i = 0; i < 6 && w.overlay === "hole"; i++) { api.advance(w); for (let k = 0; k < 120; k++) api.tick(w, 0.016); if (w.overlay === "card") api.closeOverlay(w) }
  if (w.screen !== "play") continue
  if (w.overlay === "hole" || w.overlay === "card") continue
  w.terrain = false
  for (let k = 0; k < 120; k++) api.tick(w, 0.016)
  if (w.sim.phase === "aim") {
    w.aim.power = 0.5
    w.aim.active = true
    if (!api.shoot(w)) fail("seed " + seed + " putt refused in aim state, overlay=" + w.overlay + " terrain=" + w.terrain)
  }
}

// 3. Course intros stay on the side of the menu. Random starts, skips, ticks,
// and overlay toggles, with animations on, never leave a stuck intro, and a
// putt works again once the title has had time to finish.
{
  const stuck = fresh(1)
  if (dead(stuck)) fail("a live intro counted as dead")
  stuck.intro = { effect: "slide", elapsed: 100, dur: 1800, title: "Hyprlinks", sub: "9 holes, par 27", seed: 1 }
  if (dead(stuck)) fail("an intro inside its duration counted as dead")
  stuck.intro.elapsed = 1817
  if (dead(stuck) !== "intro stuck") fail("overdue intro was not dead")
  api.tick(stuck, 0.016)
  if (stuck.intro) fail("tick left an intro past its duration")
  if (dead(stuck)) fail("tick after an overdue intro left " + dead(stuck))
  stuck.intro = { effect: "slide", elapsed: 0, dur: 0, title: "Hyprlinks", sub: "9 holes, par 27", seed: 1 }
  if (dead(stuck) !== "intro stuck") fail("a zero duration intro was not dead")
  api.tick(stuck, 0.016)
  if (stuck.intro) fail("tick left a zero duration intro")
}

for (const seed of [1, 7, 42, 2026, 99991]) {
  const r = rng(seed ^ 0x51ed)
  const w = fresh(seed)
  w.settings.animations = true
  w.reduceMotion = false
  const course = Courses.byId("builtin-hyprlinks")
  for (let n = 0; n < 120; n++) {
    const pick = r()
    let op = ""
    if (pick < 0.12) { op = "startCourse"; api.startCourse(w, course, seed) }
    else if (pick < 0.24) { op = "startId"; api.startId(w, "builtin-hyprlinks", seed) }
    else if (pick < 0.34) { op = "startPractice"; api.startPractice(w, "builtin-hyprlinks", 0, seed) }
    else if (pick < 0.46) { op = "skip"; api.skipIntro(w) }
    else if (pick < 0.58) { op = "set"; api.setOverlay(w, names[Math.floor(r() * names.length)]) }
    else if (pick < 0.66) { op = "close"; api.closeOverlay(w) }
    else if (pick < 0.74) { op = "shoot"; w.aim.power = r() < 0.5 ? 0.4 : 0; api.shoot(w) }
    else if (pick < 0.82) { op = "advance"; api.advance(w) }
    else if (pick < 0.9) { op = "retry"; api.restartHole(w) }
    else { op = "tick"; const k = 1 + Math.floor(r() * 40); for (let i = 0; i < k; i++) api.tick(w, 0.016) }
    api.tick(w, 0.016)
    const why = dead(w)
    if (why) {
      fail("intro seed " + seed + " step " + n + " after " + op + ": " + why)
      break
    }
  }
  for (let i = 0; i < 200; i++) api.tick(w, 0.016)
  if (w.transition) {
    for (let i = 0; i < 80; i++) api.tick(w, 0.016)
  }
  api.restartHole(w)
  for (let i = 0; i < 8; i++) api.tick(w, 0.016)
  if (w.screen === "play" && w.sim.phase === "aim" && !w.overlay && !w.transition && !w.intro) {
    w.aim.power = 0.5
    w.aim.active = true
    if (!api.shoot(w)) fail("intro seed " + seed + " putt refused after the intro, overlay=" + w.overlay)
  } else if (w.intro) {
    fail("intro seed " + seed + " intro still up after the drain")
  } else if (dead(w)) {
    fail("intro seed " + seed + " drain left " + dead(w))
  }
}

if (failed) process.exit(1)
console.log("PASS input")

