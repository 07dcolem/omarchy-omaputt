// Course-name intro: seven effects, timing, skip, and the animations gate.
import { loadLib } from "./load-lib.mjs"

const E = loadLib("js/Engine.js")
const Courses = loadLib("js/Courses.js")
const Course = loadLib("js/Course.js")
const Rules = loadLib("js/Rules.js")
const Session = loadLib("js/Session.js")
const Motion = loadLib("js/Motion.js")
const Intro = loadLib("js/Intro.js")

let failed = 0
function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

const names = Intro.EFFECTS.slice()
if (names.join(",") !== "decrypt,beams,rain,burn,swarm,slide,matrix") fail("effects " + names.join(","))
if (names.length !== 7) fail("effect count " + names.length)

for (let i = 0; i < names.length; i++) {
  const dur = Intro.effectDuration(names[i])
  if (dur < 1500 || dur > 2500) fail(names[i] + " duration " + dur)
}

const seen = {}
for (let seed = 1; seed <= 400; seed++) {
  const picked = Intro.pickIntro(seed, "")
  if (names.indexOf(picked) < 0) fail("picker " + picked)
  seen[picked] = true
  for (let p = 0; p < names.length; p++) {
    const next = Intro.pickIntro(seed, names[p])
    if (names.indexOf(next) < 0) fail("picker next " + next)
    if (next === names[p]) fail("repeated " + next + " seed " + seed)
  }
  if (Intro.pickIntro(seed, "") !== picked) fail("picker not stable")
}
for (let n = 0; n < names.length; n++) {
  if (!seen[names[n]]) fail("picker missed " + names[n])
}
const seeded = Intro.introSeed("builtin-hyprlinks", 99)
if (seeded !== Intro.introSeed("builtin-hyprlinks", 99)) fail("intro seed unstable")
if (Intro.introSeed("builtin-hyprlinks", 99) === Intro.introSeed("builtin-dunes", 99)) fail("intro seed ignored the course")

if (Intro.courseLine(1, 4) !== "1 hole, par 4") fail("one hole line " + Intro.courseLine(1, 4))
if (Intro.courseLine(9, 27) !== "9 holes, par 27") fail("nine hole line " + Intro.courseLine(9, 27))

const hypr = Courses.byId("builtin-hyprlinks")
let parSum = 0
for (let i = 0; i < hypr.holes.length; i++) parSum += hypr.holes[i].par
const stats = Intro.courseStats(hypr)
if (stats.holes !== hypr.holes.length || stats.par !== parSum) fail("stats " + stats.holes + " par " + stats.par + " want " + parSum)
if (stats.title !== hypr.name) fail("stats title " + stats.title)
if (stats.sub !== Intro.courseLine(hypr.holes.length, parSum)) fail("stats sub " + stats.sub)
const one = Intro.courseStats({ name: "Solo", holes: [{ par: 3 }] })
if (one.sub !== "1 hole, par 3" || one.holes !== 1 || one.par !== 3) fail("one-hole stats " + one.sub)

const title = "Hyprlinks"
const sub = stats.sub
for (let i = 0; i < names.length; i++) {
  const name = names[i]
  const dur = Intro.effectDuration(name)
  const early = Intro.introFrame(name, dur * 0.5, title, sub, 7)
  if (early.done || early.layer !== 1) fail(name + " mid layer " + early.layer + " done " + early.done)
  if (Intro.titleSettled(early)) fail(name + " settled too early")
  const held = Intro.introFrame(name, dur * 0.75, title, sub, 7)
  if (!Intro.titleSettled(held) || held.layer !== 1 || held.done) fail(name + " hold")
  if (!Intro.lineSettled(held.title, title) || !Intro.lineSettled(held.sub, sub)) fail(name + " hold text")
  const end = Intro.introFrame(name, dur, title, sub, 7)
  if (!end.done || end.layer !== 0) fail(name + " end layer " + end.layer + " done " + end.done)
  if (!Intro.lineSettled(end.title, title) || !Intro.lineSettled(end.sub, sub)) fail(name + " end text")
  if (!Intro.titleSettled(end)) fail(name + " end unsettled")
}

const wide = []
for (let i = 0; i < 32; i++) wide.push({ ch: "W", glyph: "W", opacity: 1, dx: 0, dy: 0, settled: true, scale: 1, trail: [] })
const fitted = Intro.placeTitle(wide, 300, 40, 13, 2)
if (fitted.lines.length < 1 || fitted.lines.length > 2) fail("wrap lines " + fitted.lines.length)
for (let i = 0; i < fitted.lines.length; i++) {
  if (fitted.lines[i].width > 300.5) fail("wrap width " + fitted.lines[i].width)
}
const shortName = Intro.introFrame("slide", 0, "Hyprlinks", sub, 1).title
const panelName = Intro.placeTitle(shortName, 300, 40, 13, 2)
if (panelName.ellipsis || panelName.lines.length !== 1) fail("short name ellipsis " + panelName.ellipsis + " lines " + panelName.lines.length)
const narrow = Intro.placeTitle(wide, 72, 40, 13, 2)
if (!narrow.ellipsis) fail("ellipsis was not the last resort")
for (let i = 0; i < narrow.lines.length; i++) {
  if (narrow.lines[i].width > 72.5) fail("narrow width " + narrow.lines[i].width)
}

function bind(extra) {
  const spec = { engine: E, course: Course, rules: Rules, courses: Courses }
  const keys = extra ? Object.keys(extra) : []
  for (let i = 0; i < keys.length; i++) spec[keys[i]] = extra[keys[i]]
  return Session.bind(spec)
}

const api = bind({ motion: Motion, intro: Intro })

function boot(seed, opts) {
  const w = api.create()
  if (opts && opts.animations === false) w.settings.animations = false
  if (opts && opts.reduce) w.reduceMotion = true
  api.startId(w, "builtin-hyprlinks", seed)
  return w
}

{
  const off = boot(3, { animations: false })
  if (off.intro) fail("animations off still introduced")
  const reduced = boot(3, { reduce: true })
  if (reduced.intro) fail("reduced motion still introduced")
  const noMotion = bind({ intro: Intro })
  const bare = noMotion.create()
  noMotion.startId(bare, "builtin-hyprlinks", 3)
  if (bare.intro) fail("missing motion still introduced")
  const noIntro = bind({ motion: Motion })
  const plain = noIntro.create()
  noIntro.startId(plain, "builtin-hyprlinks", 3)
  if (plain.intro) fail("missing intro lib still introduced")
  noIntro.startPractice(plain, "builtin-hyprlinks", 0, 3)
  if (plain.intro) fail("practice without intro lib")
}

{
  const w = boot(11)
  if (!w.intro) fail("startCourse made no intro")
  if (w.transition) fail("course load started a hole transition")
  if (w.intro.sub !== stats.sub || w.intro.title !== hypr.name) fail("intro copy " + w.intro.title + " / " + w.intro.sub)
  if (names.indexOf(w.intro.effect) < 0) fail("intro effect " + w.intro.effect)
  if (w.intro.dur < 1500 || w.intro.dur > 2500) fail("intro dur " + w.intro.dur)
  const first = w.intro.effect
  api.startId(w, "builtin-hyprlinks", 11)
  if (!w.intro || w.intro.effect === first) fail("second start repeated " + first)
  api.startPractice(w, "builtin-hyprlinks", 0, 11)
  if (!w.intro) fail("practice made no intro")
  if (w.intro.sub !== Intro.courseStats(w.course).sub) fail("practice sub " + w.intro.sub)
  if (w.intro.sub.indexOf(String(hypr.holes.length) + " holes") < 0 || w.intro.sub.indexOf("par " + parSum) < 0)
    fail("practice subline " + w.intro.sub)
  const angle = w.aim.angle
  const power = w.aim.power
  const overlay = w.overlay
  w.aim.power = 0.6
  w.aim.active = true
  const ballX = w.sim.ball.x
  if (api.nudgeAim(w, 0.2) !== undefined && w.aim.angle !== angle) fail("nudge during intro")
  if (w.aim.angle !== angle) fail("aim moved during intro")
  if (api.shoot(w) !== false || w.sim.phase !== "aim") fail("shoot during intro")
  if (api.setCharging(w, true) !== false || w.aim.charging || w.aim.power !== 0.6) fail("charge during intro")
  if (api.aimFromDrag(w, 30, -12) !== false) fail("drag during intro")
  if (api.toggleTerrain(w) !== false || w.terrain) fail("terrain during intro")
  w.sim.phase = "rolling"
  w.sim.ball.vx = 2
  api.tick(w, 0.05)
  if (!w.intro) fail("short tick cleared the intro")
  if (w.sim.ball.x !== ballX || w.sim.phase !== "rolling") fail("physics stepped under the intro")
  w.sim.phase = "aim"
  w.sim.ball.vx = 0
  if (!api.skipIntro(w)) fail("skip returned false")
  if (w.intro) fail("skip left the intro")
  if (w.aim.angle !== angle || w.aim.power !== 0.6 || w.overlay !== overlay) fail("skip also acted")
  api.tick(w, 0.016)
  api.nudgeAim(w, -0.08)
  if (w.aim.angle === angle) fail("aim did not move on the tick after skip")
  api.startId(w, "builtin-hyprlinks", 11)
  if (!w.intro) fail("restarted course lost the intro")
  const dur = w.intro.dur
  let steps = 0
  while (w.intro && steps < 400) {
    api.tick(w, 0.016)
    steps++
  }
  if (w.intro) fail("intro did not expire after " + steps + " ticks")
  if (steps * 16 < dur) fail("intro expired early " + steps + " dur " + dur)
  w.aim.power = 0.5
  w.aim.active = true
  if (!api.shoot(w)) fail("shoot refused after the intro expired")
}

{
  const w = boot(5)
  api.restartHole(w)
  if (w.intro) fail("retry started an intro")
  api.startId(w, "builtin-hyprlinks", 5)
  w.sim.phase = "sunk"
  w.holeShown = true
  w.overlay = "hole"
  api.advance(w)
  if (w.intro) fail("advance started an intro")
  api.startId(w, "builtin-hyprlinks", 5)
  api.quitRound(w)
  if (w.intro || w.screen !== "picker") fail("quit left intro " + (w.intro && w.intro.effect))
  api.startPractice(w, "builtin-hyprlinks", 1, 5)
  if (!w.intro) fail("practice intro missing")
  api.leavePractice(w)
  if (w.intro || w.screen !== "picker") fail("leave practice left intro")
  api.startId(w, "builtin-hyprlinks", 8)
  api.toggleAnimations(w)
  if (w.intro || w.settings.animations !== false) fail("animations off left the intro")
  api.toggleAnimations(w)
  if (w.intro) fail("turning animations on restarted the intro")
  api.startId(w, "builtin-hyprlinks", 8)
  w.settings.animations = false
  api.tick(w, 0.016)
  if (w.intro) fail("tick left the intro after animations were turned off")
  w.settings.animations = true
  w.reduceMotion = true
  api.tick(w, 0.016)
  api.startId(w, "builtin-hyprlinks", 8)
  if (w.intro) fail("reduce motion on the world still introduced")
}

if (failed) process.exit(1)
console.log("PASS intro")
