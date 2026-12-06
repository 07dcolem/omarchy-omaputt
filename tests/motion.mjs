// Hole transitions and the shared desktop curves. Physics stays untouched.
import { loadLib } from "./load-lib.mjs"

const E = loadLib("js/Engine.js")
const Courses = loadLib("js/Courses.js")
const Course = loadLib("js/Course.js")
const Rules = loadLib("js/Rules.js")
const Session = loadLib("js/Session.js")
const M = loadLib("js/Motion.js")

let failed = 0
function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

const names = M.EFFECTS.slice()
if (names.join(",") !== "pop,scroll,split,retile,workspace") fail("effects " + names.join(","))

const durations = {
  pop: M.POP_MS,
  scroll: M.SCROLL_MS,
  split: M.SPLIT_MS,
  retile: M.RETILE_MS,
  workspace: M.WORKSPACE_MS
}
for (let i = 0; i < names.length; i++) {
  const name = names[i]
  const dur = M.effectDuration(name)
  if (dur !== durations[name]) fail(name + " duration " + dur)
  if (dur < 400 || dur > 700) fail(name + " out of range " + dur)
}
if (M.WINDOWS_IN_MS !== 328 || M.WINDOWS_OUT_MS !== 119 || M.WINDOWS_MOVE_MS !== 303) fail("window timings")
if (M.FADE_IN_MS !== 138 || M.FADE_OUT_MS !== 117 || M.BORDER_MS !== 431) fail("fade or border")
if (M.POP_SCALE !== 0.87 || M.MENU_OPEN_MS !== 328 || M.MENU_CLOSE_MS !== 200) fail("menu timings")
if (M.SPLIT_MS > M.BORDER_MS || M.RETILE_MS > M.BORDER_MS) fail("border ceiling")
if (!(M.POP_IN_AT < M.WINDOWS_OUT_MS)) fail("pop does not overlap")
if (M.POP_IN_AT + M.WINDOWS_IN_MS !== M.POP_MS) fail("pop total")
if (M.SCROLL_MS < M.WINDOWS_MOVE_MS || M.SCROLL_MS > 700) fail("scroll stretch")
if (M.WORKSPACE_MS < 450 || M.WORKSPACE_MS > 550) fail("workspace band")

function near(a, b) {
  return Math.abs(a - b) < 1e-5
}
if (!near(M.sample("linear", 0.3), 0.3)) fail("linear " + M.sample("linear", 0.3))
if (!near(M.sample("easeOutQuint", 0), 0) || !near(M.sample("easeOutQuint", 1), 1)) fail("ease ends")
if (!(M.sample("easeOutQuint", 0.35) > 0.35)) fail("easeOutQuint slow end")
let prevY = -1
for (let s = 0; s <= 10; s++) {
  const y = M.sample("workspace", s / 10)
  if (y < prevY - 1e-6) fail("workspace dipped")
  prevY = y
}
if (!near(M.sample("almostLinear", 0), 0) || !near(M.sample("almostLinear", 1), 1)) fail("almostLinear ends")

const open0 = M.menuOpen(0)
const openEnd = M.menuOpen(M.MENU_OPEN_MS)
if (!near(open0.scale, M.POP_SCALE) || !near(open0.opacity, 0) || open0.done) fail("menu open start")
if (!near(openEnd.scale, 1) || !near(openEnd.opacity, 1) || !openEnd.done) fail("menu open end")
const close0 = M.menuClose(0)
const closeEnd = M.menuClose(M.MENU_CLOSE_MS)
if (!near(close0.scale, 1) || !near(close0.opacity, 1) || close0.done) fail("menu close start")
if (!near(closeEnd.scale, M.POP_SCALE) || !near(closeEnd.opacity, 0) || !closeEnd.done) fail("menu close end")

const pop0 = M.frame("pop", 0)
const popEnd = M.frame("pop", M.POP_MS)
if (!near(pop0.outScale, 1) || !near(pop0.outOpacity, 1) || !near(pop0.inOpacity, 0)) fail("pop start")
if (!near(popEnd.inScale, 1) || !near(popEnd.inOpacity, 1) || popEnd.outOpacity > 0.001) fail("pop end")
if (!near(M.frame("scroll", 0).shift, 0) || !near(M.frame("scroll", M.SCROLL_MS).shift, 1)) fail("scroll ends")
if (!(M.frame("scroll", M.SCROLL_MS * 0.35).shift > 0.35)) fail("scroll curve")
if (!near(M.frame("workspace", 0).shift, 0) || !near(M.frame("workspace", M.WORKSPACE_MS).shift, 1)) fail("workspace ends")
if (M.frame("split", 0).count !== 1) fail("split starts as one tile")
if (M.frame("split", M.SPLIT_MS).count !== 4 || M.frame("split", M.SPLIT_MS).gap > 0.001) fail("split closes")
let saw2 = false
let saw4 = false
for (let t = 0; t <= M.SPLIT_MS; t += 10) {
  const fr = M.frame("split", t)
  if (fr.count === 2) saw2 = true
  if (fr.count === 4) saw4 = true
}
if (!saw2 || !saw4) fail("split never reached 2 and 4")
const retileEnd = M.frame("retile", M.RETILE_MS)
if (M.frame("retile", 0).blend !== 0 || !near(retileEnd.blend, 1) || retileEnd.gap > 0.001) fail("retile ends")

const seen = {}
for (let seed = 1; seed <= 400; seed++) {
  const picked = M.pickEffect(seed, "")
  if (names.indexOf(picked) < 0) fail("picker " + picked)
  seen[picked] = true
  for (let p = 0; p < names.length; p++) {
    const next = M.pickEffect(seed, names[p])
    if (names.indexOf(next) < 0) fail("picker next " + next)
    if (next === names[p]) fail("repeated " + next + " seed " + seed)
  }
  const again = M.pickEffect(seed, "")
  if (again !== picked) fail("picker not stable")
}
for (let n = 0; n < names.length; n++) {
  if (!seen[names[n]]) fail("picker missed " + names[n])
}
const seeded = M.effectSeed("builtin-hyprlinks", 4, 99)
if (M.pickEffect(seeded, "pop") !== M.pickEffect(seeded, "pop")) fail("effect seed unstable")

const api = Session.bind({ engine: E, course: Course, rules: Rules, courses: Courses, motion: M })
const bare = Session.bind({ engine: E, course: Course, rules: Rules, courses: Courses })

function sink(w) {
  w.sim.phase = "sunk"
  w.sim.strokes = 2
  w.overlay = "hole"
  w.holeShown = true
}

const quiet = api.create()
if (quiet.settings.animations !== true) fail("default animations")
if (api.summary(quiet).animations !== true) fail("summary default")
api.applySettings(quiet, { version: 1, muted: false, animations: "yes" })
if (quiet.settings.animations !== true) fail("bad animations value changed default")
api.applySettings(quiet, { version: 1, weather: false })
if (quiet.settings.animations !== true) fail("partial settings cleared animations")
api.toggleAnimations(quiet)
if (quiet.settings.animations !== false || api.summary(quiet).animations !== false) fail("toggle off")
const savedOff = api.takeSave(quiet)
if (!savedOff || savedOff.settings.version !== 1 || savedOff.settings.animations !== false) fail("save off")
api.toggleAnimations(quiet)
const savedOn = api.takeSave(quiet)
if (!savedOn || savedOn.settings.animations !== true) fail("save on")
const reloaded = api.create()
api.applySettings(reloaded, savedOff.settings)
if (reloaded.settings.animations !== false) fail("reload animations")
api.applySettings(reloaded, { version: 1, muted: true })
if (reloaded.settings.animations !== false) fail("missing key cleared animations")

api.startId(quiet, "builtin-hyprlinks", 3)
quiet.settings.animations = false
const before = quiet.holeIndex
sink(quiet)
api.advance(quiet)
if (quiet.transition) fail("animations off left a transition")
if (quiet.holeIndex !== before + 1) fail("animations off did not advance")
if (quiet.sim.phase !== "aim" || quiet.overlay !== "") fail("animations off hole not ready")

sink(quiet)
quiet.settings.animations = true
quiet.reduceMotion = true
api.advance(quiet)
if (quiet.transition) fail("reduceMotion left a transition")
if (quiet.holeIndex !== before + 2) fail("reduceMotion did not advance")

const plain = bare.create()
bare.startId(plain, "builtin-hyprlinks", 3)
sink(plain)
bare.advance(plain)
if (plain.transition) fail("missing motion lib left a transition")
if (plain.holeIndex !== 1) fail("bare advance")

const live = api.create()
api.startId(live, "builtin-hyprlinks", 11)
live.reduceMotion = false
live.settings.animations = true
let last = ""
const played = []
while (live.holeIndex + 1 < live.course.holes.length) {
  sink(live)
  const index = live.holeIndex
  api.advance(live)
  if (!live.transition) fail("expected transition at " + index)
  if (names.indexOf(live.transition.effect) < 0) fail("bad effect " + live.transition.effect)
  if (live.transition.effect === last) fail("repeated " + last + " in the round")
  if (live.transition.dur < 400 || live.transition.dur > 700) fail("live dur " + live.transition.dur)
  if (!live.transition.fromHole || live.transition.fromCols < 4) fail("missing outgoing hole")
  last = live.transition.effect
  played.push(last)
  const ang = live.aim.angle
  const strokes = live.sim.strokes
  const x0 = live.sim.ball.x
  api.nudgeAim(live, 0.4)
  api.nudgePower(live, 0.2)
  api.setCharging(live, true)
  api.shoot(live)
  api.restartHole(live)
  api.toggleTerrain(live)
  api.advance(live)
  if (live.aim.angle !== ang) fail("aim moved during transition")
  if (live.sim.strokes !== strokes || live.sim.phase !== "aim") fail("shot during transition")
  if (live.holeIndex !== index + 1) fail("next during transition")
  if (live.terrain) fail("terrain during transition")
  live.sim.phase = "rolling"
  live.sim.ball.vx = 4
  api.tick(live, 0.05)
  if (live.sim.ball.x !== x0) fail("physics stepped during transition")
  if (!live.transition) fail("one tick cleared the transition")
  live.sim.phase = "aim"
  live.sim.ball.vx = 0
  live.sim.ball.vy = 0
  let guard = 0
  while (live.transition && guard++ < 40) api.tick(live, 0.05)
  if (live.transition) fail("transition stuck")
  api.nudgeAim(live, 0.2)
  if (live.aim.angle === ang) fail("aim stayed blocked")
}
if (played.length < 4) fail("too few holes " + played.length)

sink(live)
api.advance(live)
if (live.transition) fail("scorecard left a transition")
if (live.overlay !== "card") fail("scorecard overlay " + live.overlay)

const back = api.create()
api.startId(back, "builtin-hyprlinks", 5)
back.returnToEditor = true
sink(back)
const stay = back.holeIndex
api.advance(back)
if (back.transition) fail("editor return left a transition")
if (back.screen !== "editor" || back.holeIndex !== stay) fail("editor return")

const retry = api.create()
api.startId(retry, "builtin-hyprlinks", 5)
retry.sim.strokes = 3
api.restartHole(retry)
if (retry.transition) fail("retry left a transition")
if (retry.holeIndex !== 0 || retry.sim.strokes !== 0) fail("retry hole")

if (!M.animationsWanted({ animations: true }, false)) fail("wanted on")
if (M.animationsWanted({ animations: false }, false)) fail("wanted off")
if (M.animationsWanted({ animations: true }, true)) fail("wanted reduce")
if (!M.animationsWanted({}, false)) fail("wanted missing key")

if (failed) {
  console.error("FAIL motion " + failed)
  process.exit(1)
}
console.log("PASS motion " + played.join(","))
