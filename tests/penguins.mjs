// Raining penguins: motion, exclusion, honk, reduced motion, clear-day physics.
import { loadLib } from "./load-lib.mjs"

const E = loadLib("js/Engine.js")
const Courses = loadLib("js/Courses.js")
const Course = loadLib("js/Course.js")
const Rules = loadLib("js/Rules.js")
const Session = loadLib("js/Session.js")
const api = Session.bind({ engine: E, course: Course, rules: Rules, courses: Courses })

let failed = 0
function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

if (Math.abs(E.PENGUIN_RATE - 1 / 50) > 1e-12) fail("PENGUIN_RATE " + E.PENGUIN_RATE)

const course = Courses.builtins()[0]
const hole0 = course.holes[0]
const wind = { angle: 0.4, mph: 6 }
const angle = Math.atan2(hole0.cup.y - hole0.tee.y, hole0.cup.x - hole0.tee.x)
const power = 0.62

function shoot(weather) {
  return E.playShot(hole0, hole0.tee.x, hole0.tee.y, angle, power, wind, E.STEP, weather, 0)
}

const clearShot = shoot(null)
const clearHash = E.fnv(clearShot.pts)
if (clearHash !== "5bd75d02") fail("clear hash " + clearHash)
const penShot = shoot({ type: "penguins", phase: 1.2, seed: 9 })
if (E.fnv(penShot.pts) !== clearHash) fail("penguin playShot " + E.fnv(penShot.pts))

function twoShot(weather) {
  const first = shoot(weather)
  const second = E.playShot(hole0, first.ball.x, first.ball.y, angle, power, wind, E.STEP, weather, 0)
  return E.fnv(first.pts.concat(second.pts))
}
const twoClear = twoShot(null)
const twoPen = twoShot({ type: "penguins", phase: 0.2, seed: 4 })
if (twoClear !== "6e0a95ca") fail("two-shot " + twoClear)
if (twoPen !== twoClear) fail("penguin two-shot " + twoPen)

const ballA = { x: hole0.tee.x, y: hole0.tee.y, vx: 2.2, vy: -1.4, spin: 0 }
const ballB = { x: ballA.x, y: ballA.y, vx: ballA.vx, vy: ballA.vy, spin: 0 }
const penWeather = { type: "penguins", phase: 0.4, seed: 9 }
for (let step = 0; step < 120; step++) {
  E.stepBall(hole0, ballA, wind, E.STEP)
  E.stepBall(hole0, ballB, wind, E.STEP, penWeather, step * E.STEP)
  if (ballA.x !== ballB.x || ballA.y !== ballB.y || ballA.vx !== ballB.vx || ballA.vy !== ballB.vy) {
    fail("stepBall diverged at " + step)
    break
  }
}

let penguinSeed = 0
for (let s = 1; s < 8000; s++) {
  if (E.rollHoleWeather(course.id, 0, s).type === "penguins") {
    penguinSeed = s
    break
  }
}
if (!penguinSeed) fail("no penguin seed")

function fresh(seed) {
  const w = api.create()
  w.settings.weather = true
  w.settings.muted = true
  api.startCourse(w, course, seed || penguinSeed)
  return w
}

function tickFor(w, seconds, dt) {
  const step = dt || 0.05
  const n = Math.round(seconds / step)
  for (let i = 0; i < n; i++) api.tick(w, step)
}

function gapFor(size) {
  const rad = (size > 0 ? size : 1) * 0.48
  return 0.7 + 0.5 * rad
}

function distSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax
  const vy = by - ay
  const len2 = vx * vx + vy * vy
  let t = 0
  if (len2 > 1e-8) {
    t = ((px - ax) * vx + (py - ay) * vy) / len2
    if (t < 0) t = 0
    else if (t > 1) t = 1
  }
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t))
}

if (penguinSeed) {
  const w = fresh(penguinSeed)
  if (api.summary(w).weather !== "penguins") fail("hud weather " + api.summary(w).weather)
  api.tick(w, 0.05)
  const flock = w.penguins || []
  if (flock.length < 4 || flock.length > 8) fail("flock " + flock.length)
  const sizes = []
  const states = {}
  for (let i = 0; i < flock.length; i++) {
    const p = flock[i]
    states[p.state] = (states[p.state] || 0) + 1
    if (!(p.size >= 0.8 && p.size <= 1.2)) fail("size " + p.size)
    else sizes.push(p.size)
  }
  if (sizes.length >= 2 && sizes[0] === sizes[sizes.length - 1] && sizes.every(function (s) { return s === sizes[0] }))
    fail("sizes identical")
  if (!states.fall) fail("spawn missing fall " + JSON.stringify(states))
  if (!states.walk && !states.slide && !states.wave) fail("spawn missing ground bird " + JSON.stringify(states))

  const prog = []
  const seen = {}
  for (let n = 0; n < 700; n++) {
    api.tick(w, 0.05)
    const list = w.penguins || []
    if (list.length > 8) fail("grew " + list.length)
    for (let i = 0; i < list.length; i++) {
      const st = list[i].state
      seen[st] = true
      const at = prog[i] || 0
      if (st === "fall" && at === 0) prog[i] = 1
      else if (st === "bounce" && at === 1) prog[i] = 2
      else if (at === 2 && (st === "walk" || st === "slide" || st === "look" || st === "hop" || st === "wave"))
        prog[i] = 3
    }
  }
  if (prog.indexOf(3) < 0) fail("no fall-bounce-after " + JSON.stringify(seen) + " prog " + prog.join(","))
  if (w.sfx.indexOf("honk") >= 0) fail("muted honk")

  const again = fresh(penguinSeed)
  const twin = fresh(penguinSeed)
  tickFor(again, 3, 0.05)
  tickFor(twin, 3, 0.05)
  const sig = function (world) {
    return (world.penguins || []).map(function (p) {
      return [p.state, p.x.toFixed(3), p.y.toFixed(3), p.size, p.rot.toFixed(3)].join(",")
    }).join(";")
  }
  if (sig(again) !== sig(twin)) fail("flock not seeded")

  const quiet = fresh(penguinSeed)
  quiet.settings.muted = false
  quiet.reduceMotion = true
  quiet.penguins = []
  api.tick(quiet, 0.05)
  const still = quiet.penguins || []
  if (still.length < 1 || still.length > 3) fail("still count " + still.length)
  const parked = still.map(function (p) { return [p.x, p.y, p.state, p.rot, p.size] })
  for (let i = 0; i < still.length; i++) {
    const p = still[i]
    if (!(p.size >= 0.8 && p.size <= 1.2)) fail("still size " + p.size)
    if (p.state !== "stand") fail("still state " + p.state)
    const ball = quiet.sim.ball
    const hole = course.holes[0]
    const gap = gapFor(p.size)
    if (Math.hypot(p.x - ball.x, p.y - ball.y) < gap) fail("still on ball")
    if (Math.hypot(p.x - hole.cup.x, p.y - hole.cup.y) < gap) fail("still on cup")
    const len = Math.max(0.95, (quiet.aim.power || 0) * 5.2)
    const x2 = ball.x + Math.cos(quiet.aim.angle) * len
    const y2 = ball.y + Math.sin(quiet.aim.angle) * len
    if (distSeg(p.x, p.y, ball.x, ball.y, x2, y2) < gap) fail("still on aim")
  }
  const t0 = quiet.simTime
  tickFor(quiet, 1.2, 0.05)
  if (quiet.simTime <= t0) fail("clock frozen")
  const later = quiet.penguins || []
  if (later.length !== parked.length) fail("still count changed")
  for (let i = 0; i < parked.length; i++) {
    const p = later[i]
    if (p.x !== parked[i][0] || p.y !== parked[i][1] || p.state !== "stand" || p.rot !== 0)
      fail("still moved " + i)
  }
  if ((quiet.sfx || []).indexOf("honk") >= 0) fail("still honk")

  quiet.weather = { type: "clear", kind: "clear", bad: false, penguins: false, seed: 0, phase: 0 }
  api.tick(quiet, 0.05)
  if (quiet.penguins && quiet.penguins.length) fail("clear left birds")

  const loud = fresh(penguinSeed)
  loud.settings.muted = false
  let honks = 0
  let lastHonk = -100
  let minGap = 99
  for (let n = 0; n < 900; n++) {
    api.tick(loud, 0.05)
    const q = loud.sfx || []
    for (let k = 0; k < q.length; k++) {
      if (q[k] !== "honk") continue
      honks++
      const now = loud.simTime || 0
      const gap = now - lastHonk
      if (gap < minGap) minGap = gap
      if (lastHonk > -50 && gap < 2.5) fail("honk gap " + gap)
      lastHonk = now
    }
    loud.sfx = []
  }
  if (honks < 1) fail("unmuted never honked")
  else if (minGap < 2.5) fail("honk min " + minGap)
  console.log("honks " + honks + " minGap " + (minGap < 90 ? minGap.toFixed(2) : "n/a"))

  const side = course.holes[1]
  const slide = api.create()
  slide.screen = "play"
  slide.course = course
  slide.holeIndex = 1
  slide.settings.muted = true
  slide.settings.weather = true
  slide.weather = { type: "penguins", kind: "clear", bad: false, penguins: true, seed: 11, phase: 0 }
  slide.sim.phase = "aim"
  slide.sim.ball = { x: side.tee.x, y: side.tee.y, vx: 0, vy: 0, spin: 0 }
  slide.aim = { active: false, angle: 0, power: 0, charging: false }
  const spot = { x: 4.5, y: 8.5 }
  const g0 = E.sampleGradient(side, spot.x, spot.y)
  const mag0 = Math.hypot(g0.dhdx, g0.dhdy)
  if (!(mag0 >= 0.09)) fail("sidehill grade " + mag0)
  const downX = -g0.dhdx / mag0
  const downY = -g0.dhdy / mag0
  slide.penguins = [{
    x: spot.x, y: spot.y, vx: 0, vy: 0, rot: 0, vr: 0,
    facing: 1, state: "slide", action: "slide", size: 1, squash: 1, flap: 1,
    umbrella: false, land: true, t: 0, still: false, ground: spot.y
  }]
  tickFor(slide, 0.5, 0.05)
  const moved = slide.penguins && slide.penguins[0]
  if (!moved) fail("slide vanished")
  else {
    const dx = moved.x - spot.x
    const dy = moved.y - spot.y
    const dist = Math.hypot(dx, dy)
    if (!(dist > 0.45)) fail("slide dist " + dist)
    else {
      const ux = dx / dist
      const uy = dy / dist
      if (Math.abs(ux - downX) > 0.08 || Math.abs(uy - downY) > 0.08)
        fail("slide dir " + ux.toFixed(3) + "," + uy.toFixed(3) + " vs " + downX.toFixed(3) + "," + downY.toFixed(3))
    }
  }

  const avoid = fresh(penguinSeed)
  const play = course.holes[0]
  const rad = 0.48
  const gap = 0.7 + 0.5 * rad
  avoid.sim.ball.x = 4.5
  avoid.sim.ball.y = 7.5
  avoid.sim.phase = "aim"
  avoid.aim.active = true
  avoid.aim.angle = 0
  avoid.aim.power = 0.45
  avoid.penguins = [{
    x: 4.5 - gap - 0.2, y: 7.5, vx: 0, vy: 0, rot: 0, vr: 0,
    facing: 1, state: "walk", action: "walk", size: 1, squash: 1, flap: 0,
    umbrella: false, land: true, t: 0, still: false, ground: 7.5,
    slideOk: false, lookOk: false, waveOk: false, hopOk: false
  }]
  let nearest = 99
  for (let n = 0; n < 40; n++) {
    api.tick(avoid, 0.05)
    const bird = avoid.penguins && avoid.penguins[0]
    if (!bird) { fail("walker vanished"); break }
    if (!isFinite(bird.x) || !isFinite(bird.y)) {
      fail("walker not finite")
      break
    }
    const d = Math.hypot(bird.x - avoid.sim.ball.x, bird.y - avoid.sim.ball.y)
    if (d < nearest) nearest = d
  }
  if (nearest < gap - 0.06) fail("walked into ball " + nearest.toFixed(3) + " gap " + gap.toFixed(3))

  const onAim = fresh(penguinSeed)
  onAim.sim.ball.x = 3.2
  onAim.sim.ball.y = 6.5
  onAim.sim.phase = "aim"
  onAim.aim.active = true
  onAim.aim.angle = 0
  onAim.aim.power = 0.5
  const aimLen = Math.max(0.95, 0.5 * 5.2)
  onAim.penguins = [{
    x: 3.2 + aimLen * 0.62, y: 6.5, vx: 0, vy: 0, rot: 0, vr: 0,
    facing: 1, state: "walk", action: "walk", size: 1, squash: 1, flap: 0,
    umbrella: false, land: true, t: 0, still: false, ground: 6.5,
    slideOk: false, lookOk: false, waveOk: false, hopOk: false
  }]
  tickFor(onAim, 1.2, 0.05)
  const shifted = onAim.penguins && onAim.penguins[0]
  if (!shifted) fail("aim bird vanished")
  else {
    const left = distSeg(shifted.x, shifted.y, onAim.sim.ball.x, onAim.sim.ball.y, onAim.sim.ball.x + aimLen, onAim.sim.ball.y)
    if (left < gap * 0.85) fail("stayed on aim " + left.toFixed(3))
  }

  const paused = fresh(penguinSeed)
  api.tick(paused, 0.05)
  const before = (paused.penguins || []).map(function (p) { return p.x + "," + p.y + "," + p.state })
  paused.overlay = "pause"
  tickFor(paused, 0.4, 0.05)
  const after = (paused.penguins || []).map(function (p) { return p.x + "," + p.y + "," + p.state })
  if (before.join("|") !== after.join("|")) fail("pause moved flock")
  if (play.cols < 1) fail("hole")
}

if (failed) {
  console.error("FAIL penguins " + failed)
  process.exit(1)
}
console.log("PASS penguins")
