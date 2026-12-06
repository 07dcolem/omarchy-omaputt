// Fixed-step playShot hashes for one Hyprlinks hole.
import { loadLib } from "./load-lib.mjs"

const E = loadLib("js/Engine.js")
const Courses = loadLib("js/Courses.js")

let failed = 0
function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

const course = Courses.builtins()[0]
const hole = course.holes[0]
const wind = { angle: 0.4, mph: 6 }
const angle = Math.atan2(hole.cup.y - hole.tee.y, hole.cup.x - hole.tee.x)
const power = 0.62

function shoot(frameDt, x, y) {
  return E.playShot(hole, x, y, angle, power, wind, frameDt)
}

function ended(shot) {
  return !!(shot && shot.result && (shot.result.rest || shot.result.sunk || shot.result.hazard))
}

const dts = [E.STEP, 1 / 60, 1 / 30]
const hashes = []
for (let i = 0; i < dts.length; i++) {
  const a = shoot(dts[i], hole.tee.x, hole.tee.y)
  const b = shoot(dts[i], hole.tee.x, hole.tee.y)
  if (!ended(a) || !a.result.rest) {
    fail("frameDt " + dts[i] + " did not rest result=" + JSON.stringify(a && a.result))
    continue
  }
  const ha = E.fnv(a.pts)
  const hb = E.fnv(b.pts)
  if (ha !== hb) fail("two calls differ at dt " + dts[i] + " " + ha + " vs " + hb)
  hashes.push(ha)
}
if (hashes.length === dts.length) {
  for (let i = 1; i < hashes.length; i++) {
    if (hashes[i] !== hashes[0]) fail("frameDt hash " + hashes[i] + " != " + hashes[0])
  }
}

function twoShot(dt) {
  const first = shoot(dt, hole.tee.x, hole.tee.y)
  if (!ended(first)) return null
  const second = shoot(dt, first.ball.x, first.ball.y)
  if (!ended(second)) return null
  return E.fnv(first.pts.concat(second.pts))
}

const seqA = twoShot(E.STEP)
const seqB = twoShot(E.STEP)
if (seqA === null || seqB === null) fail("two-shot sequence did not finish")
else if (seqA !== seqB) fail("two-shot hash unstable " + seqA + " vs " + seqB)
else {
  const seq60 = twoShot(1 / 60)
  const seq30 = twoShot(1 / 30)
  if (seq60 !== seqA || seq30 !== seqA) fail("two-shot frameDt hash " + seqA + " " + seq60 + " " + seq30)
}

if (failed) {
  console.error("FAIL physics " + failed)
  process.exit(1)
}
console.log("PASS physics hash " + hashes[0] + " twoshot " + seqA)
