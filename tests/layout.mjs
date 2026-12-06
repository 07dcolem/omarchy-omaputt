// Panel card size: every built-in hole, plus a wide map, fills the width.
import { loadLib } from "./load-lib.mjs"

const Layout = loadLib("js/Layout.js")
const Courses = loadLib("js/Courses.js")

let failed = 0
let checked = 0

function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

const frame = { frameLeft: 16, frameRight: 16, frameTop: 16, frameBottom: 16 }
const screen = { screenW: 1920, screenH: 1080, maxW: 0, maxH: 0 }

function insets() {
  return frame.frameLeft + frame.frameRight + Layout.STAGE_INSET
}

function checkHole(label, cols, rows) {
  checked++
  const fit = Layout.panelContent(Object.assign({ cols: cols, rows: rows, haveHole: true }, frame, screen))
  const side = insets()
  if (fit.contentWidth - fit.fieldWidth !== side) {
    fail(label + " insets " + (fit.contentWidth - fit.fieldWidth) + " want " + side)
  }
  if (fit.gutter < 0 || fit.gutter > 2) fail(label + " gutter " + fit.gutter)
  if (fit.contentWidth < fit.minWidth || fit.contentWidth > fit.maxWidth) {
    fail(label + " width " + fit.contentWidth + " outside " + fit.minWidth + ".." + fit.maxWidth)
  }
  if (fit.contentHeight < fit.minHeight || fit.contentHeight > fit.maxHeight) {
    fail(label + " height " + fit.contentHeight + " outside " + fit.minHeight + ".." + fit.maxHeight)
  }
  const gvW = fit.contentWidth - frame.frameLeft - frame.frameRight
  const gvH = fit.contentHeight - frame.frameTop - frame.frameBottom - Layout.LOGO
  const stageW = gvW - Layout.STAGE_INSET
  const stageH = gvH - Layout.PANEL_TOP - Layout.PANEL_BOTTOM
  const tile = Math.max(4, Math.floor(Math.min(stageW / cols, stageH / rows)))
  const gutter = stageW - cols * tile
  if (gutter < 0 || gutter > 2) fail(label + " stage gutter " + gutter + " tile " + tile + " stage " + stageW)
  const vertical = stageH - rows * tile
  if (vertical < 0 || vertical > 2) fail(label + " vertical gutter " + vertical)
  return fit
}

const courses = Courses.builtins()
let holes = 0
for (let c = 0; c < courses.length; c++) {
  const course = courses[c]
  const list = course.holes || []
  for (let h = 0; h < list.length; h++) {
    holes++
    checkHole(course.name + " " + list[h].name + " " + list[h].cols + "x" + list[h].rows, list[h].cols, list[h].rows)
  }
}
if (holes !== 27) fail("hole count " + holes)

const wide = checkHole("custom 32x8", 32, 8)
if (!(wide.contentHeight < Layout.PREFERRED_H)) fail("wide height did not shrink " + wide.contentHeight)
if (!(wide.contentWidth <= wide.maxWidth)) fail("wide width " + wide.contentWidth)
if (!(wide.fieldWidth <= wide.maxWidth - insets())) fail("wide field " + wide.fieldWidth)

const capped = Layout.panelContent(Object.assign({ cols: 32, rows: 8, haveHole: true }, frame, screen, { maxW: 520, maxH: 700 }))
if (capped.contentWidth > 520) fail("capped width " + capped.contentWidth)
if (capped.contentWidth - capped.fieldWidth !== insets()) fail("capped insets")
if (!(capped.contentHeight < wide.contentHeight)) fail("capped height " + capped.contentHeight + " vs " + wide.contentHeight)
const capStage = capped.contentWidth - frame.frameLeft - frame.frameRight - Layout.STAGE_INSET
const capGutter = capStage - capped.fieldWidth
if (capGutter < 0 || capGutter > 2) fail("capped gutter " + capGutter)

const compact = Layout.panelContent(Object.assign({ haveHole: false }, frame, screen))
if (compact.contentWidth !== Layout.COMPACT_W || compact.contentHeight !== Layout.COMPACT_H) {
  fail("compact " + compact.contentWidth + "x" + compact.contentHeight)
}
if (compact.contentWidth > compact.maxWidth || compact.contentHeight > compact.maxHeight) fail("compact clamps")

const origin = Layout.layerOrigin(200, 120, 400, 300, 2, 0, 0)
if (Math.abs(origin.x) > 0.01) fail("edge x " + origin.x)
if (Math.abs(origin.y) > 0.01) fail("edge y " + origin.y)
const scaledW = 400 * 2
const scaledH = 300 * 2
if (origin.x < 200 - scaledW - 0.01 || origin.x > 0.01) fail("empty left " + origin.x)
if (origin.y < 120 - scaledH - 0.01 || origin.y > 0.01) fail("empty top " + origin.y)

const centered = Layout.layerOrigin(400, 300, 50, 40, 2, 10, 10)
if (Math.abs(centered.x - (400 - 100) / 2) > 0.01) fail("center x " + centered.x)
if (Math.abs(centered.y - (300 - 80) / 2) > 0.01) fail("center y " + centered.y)

const delta = Layout.aimDelta(180, 90, 40, 20, 2, 3, 4, 10)
const ballX = 40 + 3 * 10 * 2
const ballY = 20 + 4 * 10 * 2
if (Math.abs(delta.dx - (180 - ballX)) > 0.001 || Math.abs(delta.dy - (90 - ballY)) > 0.001) {
  fail("aim delta " + delta.dx + "," + delta.dy)
}
const zero = Layout.aimDelta(ballX, ballY, 40, 20, 2, 3, 4, 10)
if (Math.abs(zero.dx) > 0.001 || Math.abs(zero.dy) > 0.001) fail("ball delta")

if (Layout.stepZoom(2, 0.25) !== 2.25) fail("zoom step up")
if (Layout.stepZoom(3, 0.25) !== 3) fail("zoom cap high")
if (Layout.stepZoom(1.5, -0.25) !== 1.5) fail("zoom cap low")
if (Layout.ZOOM_DEFAULT !== 2) fail("zoom default")

if (failed) {
  console.error("FAIL layout " + failed + " of " + checked)
  process.exit(1)
}
console.log("PASS layout holes " + holes + " checks " + checked)
