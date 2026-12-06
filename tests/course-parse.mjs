// Course.parse boundaries, fixed errors, and a seeded fuzz pass.
import { loadLib } from "./load-lib.mjs"

const C = loadLib("js/Course.js")
const E = loadLib("js/Engine.js")

const TOKEN = "MARKER-INPUT-ECHO"
const ERROR_SET = new Set(Object.keys(C.ERRORS).map((k) => C.ERRORS[k]))
let failed = 0
let passed = 0

function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

function ok(msg) {
  passed++
  if (msg) console.log("PASS " + msg)
}

function assert(cond, msg) {
  if (!cond) fail(msg)
  else passed++
}

function grid(cols, rows, paint) {
  const map = []
  for (let r = 0; r < rows; r++) {
    let line = ""
    for (let c = 0; c < cols; c++) line += paint ? paint(c, r) : "."
    map.push(line)
  }
  return map
}

function hole(cols, rows, extra) {
  const h = {
    name: "Hole",
    par: 3,
    map: grid(cols, rows, (c, r) => {
      if (r === 1 && c === 1) return "C"
      if (r === rows - 2 && c === 1) return "T"
      return "."
    }),
    heights: new Array(cols * rows).fill(0)
  }
  if (extra) {
    const keys = Object.keys(extra)
    for (let i = 0; i < keys.length; i++) h[keys[i]] = extra[keys[i]]
  }
  return h
}

function courseOf(holes, extra) {
  const doc = { version: 1, name: "Links", author: "Ada", holes: holes }
  if (extra) {
    const keys = Object.keys(extra)
    for (let i = 0; i < keys.length; i++) doc[keys[i]] = extra[keys[i]]
  }
  return doc
}

function noEcho(err, label) {
  if (typeof err !== "string" || !ERROR_SET.has(err)) {
    fail(label + " error not in ERRORS: " + err)
    return
  }
  if (err.indexOf(TOKEN) !== -1) fail(label + " echoed input: " + err)
}

function expect(input, code, label) {
  let result
  try {
    result = C.parse(input)
  } catch (e) {
    fail(label + " threw " + e)
    return
  }
  if (!result || result.ok !== false) {
    fail(label + " expected " + code + " got ok")
    return
  }
  const want = C.ERRORS[code]
  if (result.error !== want) fail(label + " error " + JSON.stringify(result.error) + " != " + want)
  else passed++
  noEcho(result.error, label)
}

function safeParse(input) {
  try {
    return { threw: false, result: C.parse(input) }
  } catch (e) {
    return { threw: true, error: e }
  }
}

const baseHole = hole(6, 5, { heights: new Array(30).fill(0).map((_, i) => (i === 0 ? 1 / 3 : i === 1 ? 1.25 : 0)) })
const built = courseOf([baseHole])
const first = safeParse(built)
assert(first.result && first.result.ok, "valid course parses")
if (first.result && first.result.ok) {
  const json1 = C.courseToJson(first.result.course)
  const second = safeParse(json1)
  assert(second.result && second.result.ok, "round-trip parse")
  if (second.result && second.result.ok) {
    const json2 = C.courseToJson(second.result.course)
    assert(json1 === json2, "courseToJson stable on second pass")
  }
}

const tiny = C.courseToJson(C.parse(courseOf([hole(4, 4)])).course)
assert(tiny.length < C.MAX_BYTES, "fixture fits under the byte cap")
const padded = tiny + " ".repeat(C.MAX_BYTES - tiny.length)
assert(padded.length === 240000, "padded length 240000")
const paddedParse = safeParse(padded)
assert(paddedParse.result && paddedParse.result.ok, "240000 bytes succeeds")

const marked = JSON.parse(tiny)
marked.note = TOKEN
let oversized = JSON.stringify(marked)
if (oversized.length > 240001) fail("marker payload already oversized")
oversized += " ".repeat(240001 - oversized.length)
assert(oversized.length === 240001 && oversized.indexOf(TOKEN) !== -1, "240001 payload carries marker")
expect(oversized, "large", "240001 bytes")

const eighteen = safeParse(courseOf(new Array(18).fill(0).map(() => hole(4, 4))))
assert(eighteen.result && eighteen.result.ok && eighteen.result.course.holes.length === 18, "18 holes ok")
const many = courseOf(new Array(19).fill(0).map(() => hole(4, 4, { name: TOKEN })))
expect(many, "many", "19 holes")

const wide = safeParse(courseOf([hole(24, 32)]))
assert(wide.result && wide.result.ok && wide.result.course.holes[0].cols === 24 && wide.result.course.holes[0].rows === 32, "24x32 ok")
expect(courseOf([hole(25, 4)]), "big", "25 cols")
expect(courseOf([hole(4, 33)]), "big", "33 rows")
const min = safeParse(courseOf([hole(4, 4)]))
assert(min.result && min.result.ok, "4x4 ok")
expect(courseOf([hole(3, 4)]), "small", "3 cols")
expect(courseOf([hole(4, 3)]), "small", "3 rows")

const ragged = hole(4, 4)
ragged.map[1] = "....."
ragged.heights = new Array(4 * 4).fill(0)
ragged.name = TOKEN
expect(courseOf([ragged]), "ragged", "non-rectangular")

const badTile = hole(4, 4, { name: TOKEN })
badTile.map[1] = "..X."
expect(courseOf([badTile]), "tile", "bad tile")

function heightsOf(value) {
  const h = hole(4, 4, { name: TOKEN })
  h.heights = new Array(16).fill(0)
  h.heights[3] = value
  return courseOf([h])
}
expect(heightsOf(NaN), "heightval", "NaN height")
expect(heightsOf(Infinity), "heightval", "Infinity height")
expect(heightsOf(-Infinity), "heightval", "-Infinity height")
expect(heightsOf(1e20), "heightval", "1e20 height rejected")
expect(heightsOf(-100), "heightval", "-100 height rejected")
expect(heightsOf(8.01), "heightval", "height above 8 rejected")
expect(heightsOf(-1.51), "heightval", "height below -1.5 rejected")
const digitHi = hole(4, 4, { name: TOKEN })
digitHi.heights = ["0000", "0000", "0009", "0000"]
expect(courseOf([digitHi]), "heightval", "string height 9 rejected")
const hiEdge = safeParse(heightsOf(8))
assert(hiEdge.result && hiEdge.result.ok && hiEdge.result.course.holes[0].heights[3] === 8, "height 8 stays")
const loEdge = safeParse(heightsOf(-1.5))
assert(loEdge.result && loEdge.result.ok && loEdge.result.course.holes[0].heights[3] === -1.5, "height -1.5 stays")
expect(courseOf([hole(4, 4, { par: -5 })]), "numbers", "par -5 rejected")
expect(courseOf([hole(4, 4, { par: 0 })]), "numbers", "par 0 rejected")
expect(courseOf([hole(4, 4, { par: 9 })]), "numbers", "par 9 rejected")
expect(courseOf([hole(4, 4, { par: 1.5 })]), "numbers", "par 1.5 rejected")
const parLo = safeParse(courseOf([hole(4, 4, { par: 1 })]))
assert(parLo.result && parLo.result.ok && parLo.result.course.holes[0].par === 1, "par 1 stays")
const parHi = safeParse(courseOf([hole(4, 4, { par: 8 })]))
assert(parHi.result && parHi.result.ok && parHi.result.course.holes[0].par === 8, "par 8 stays")

const waterMap = grid(4, 4, (c, r) => (r === 2 ? "W" : "."))
expect(courseOf([{
  name: TOKEN, par: 3, map: waterMap,
  tee: { x: 0.5, y: 0.5 }, cup: { x: 0.5, y: 2.5 }
}]), "cup", "cup on water")
expect(courseOf([{
  name: TOKEN, par: 3, map: waterMap,
  tee: { x: 0.5, y: 2.5 }, cup: { x: 0.5, y: 0.5 }
}]), "tee", "tee on water")
expect(courseOf([{
  name: TOKEN, par: 3, map: grid(4, 4),
  tee: { x: -1, y: 0.5 }, cup: { x: 1.5, y: 1.5 }
}]), "tee", "tee off map")
expect(courseOf([{
  name: TOKEN, par: 3, map: grid(4, 4),
  tee: { x: 0.5, y: 0.5 }, cup: { x: 100, y: 1 }
}]), "cup", "cup off map")

expect({ name: TOKEN, author: "Ada", holes: [hole(4, 4)] }, "version", "missing version")
expect('["' + TOKEN + '"]', "object", "root array")
expect('"' + TOKEN + '"', "object", "root string")
const rawString = safeParse(TOKEN)
assert(rawString.result && rawString.result.ok === false, "raw string does not throw")
if (rawString.result) noEcho(rawString.result.error, "raw string")

expect(courseOf([hole(4, 4)], { name: TOKEN + "/club" }), "cname", "slash in course name")
expect(courseOf([hole(4, 4, { name: "Hole\t" + TOKEN })]), "hname", "tab in hole name")
expect(courseOf([hole(4, 4)], { author: "Ada\r" + TOKEN }), "author", "CR in author")
expect(courseOf([hole(4, 4)], { name: "Bad\n" + TOKEN }), "cname", "LF in course name")
expect(courseOf([hole(4, 4)], { name: "Bad\u0007" + TOKEN }), "cname", "control in course name")
expect(courseOf([hole(4, 4)], { author: "Bad\u007f" + TOKEN }), "author", "DEL in author")

let nest = TOKEN
for (let i = 0; i < 13; i++) nest = { k: nest }
const deep = safeParse({ version: 1, name: "N", nest: nest })
assert(deep.threw === false, "deep nest must not throw")
if (!deep.threw) {
  assert(deep.result && deep.result.error === C.ERRORS.deep, "deep nest error")
  if (deep.result) noEcho(deep.result.error, "deep nest")
}

const proto = Object.create(null)
proto.version = 1
proto.name = "Ok"
proto.author = "Ok"
proto.holes = [hole(4, 4)]
proto["__proto__"] = { pollutedMarker: TOKEN }
proto.constructor = { prototype: { pollutedMarker: TOKEN } }
proto.prototype = { pollutedMarker: TOKEN }
const protoResult = safeParse(proto)
assert(protoResult.threw === false, "__proto__ keys must not throw")
assert(Object.prototype.pollutedMarker === undefined, "__proto__ polluted Object.prototype")
if (protoResult.result && protoResult.result.ok) {
  assert(JSON.stringify(protoResult.result.course).indexOf(TOKEN) === -1, "proto keys dropped")
}

const protoJson = JSON.parse(
  '{"version":1,"name":"Ok","author":"Ok","__proto__":{"pollutedMarker":"' + TOKEN +
  '"},"constructor":{"prototype":{"pollutedMarker":"' + TOKEN +
  '"}},"prototype":{"x":1},"holes":' + JSON.stringify([hole(4, 4)]) + "}"
)
const protoJsonResult = safeParse(protoJson)
assert(protoJsonResult.threw === false, "JSON __proto__ must not throw")
assert(Object.prototype.pollutedMarker === undefined, "JSON __proto__ polluted Object.prototype")

const cycle = { version: 1, name: TOKEN }
cycle.self = cycle
const cycleResult = safeParse(cycle)
assert(cycleResult.threw === false, "cycle must not throw")
if (cycleResult.result) noEcho(cycleResult.result.error, "cycle")

const unknown = courseOf([hole(4, 4)])
unknown.secret = TOKEN
unknown.holes[0].bonus = TOKEN
unknown.holes[0].tee = { x: 1.5, y: 3.5, z: TOKEN }
unknown.holes[0].cup = { x: 1.5, y: 1.5, extra: TOKEN }
const dropped = safeParse(unknown)
assert(dropped.result && dropped.result.ok, "unknown keys still parse")
if (dropped.result && dropped.result.ok) {
  const dumped = JSON.stringify(dropped.result.course)
  assert(dumped.indexOf(TOKEN) === -1, "unknown keys dropped")
  assert(dropped.result.course.secret === undefined, "root extra dropped")
  assert(dropped.result.course.holes[0].bonus === undefined, "hole extra dropped")
  const keys = Object.keys(dropped.result.course).sort().join(",")
  assert(keys === "author,holes,id,name,version", "course keys " + keys)
}

function checkSuccess(result, label) {
  if (!result || result.ok !== true) {
    fail(label + " not ok")
    return
  }
  const course = result.course
  if (!course || !Array.isArray(course.holes) || course.holes.length > 18) {
    fail(label + " holes " + (course && course.holes && course.holes.length))
    return
  }
  if (course.name.length > C.COURSE_NAME || course.author.length > C.AUTHOR_NAME) {
    fail(label + " name cap")
  }
  for (let i = 0; i < course.holes.length; i++) {
    const h = course.holes[i]
    if (h.cols > C.MAX_COLS || h.rows > C.MAX_ROWS || h.cols < C.MIN_COLS || h.rows < C.MIN_ROWS) {
      fail(label + " map size " + h.cols + "x" + h.rows)
    }
    if (!h.surfaces || h.surfaces.length !== h.cols * h.rows) fail(label + " surfaces length")
    if (h.name.length > C.HOLE_NAME) fail(label + " hole name cap")
    if (typeof h.par !== "number" || h.par < 1 || h.par > 8) fail(label + " par " + h.par)
    if (!h.heights || h.heights.length !== h.cols * h.rows) fail(label + " heights length")
    else {
      for (let k = 0; k < h.heights.length; k++) {
        const v = h.heights[k]
        if (typeof v !== "number" || v < -1.5 || v > 8) fail(label + " height " + v)
      }
    }
    const map = C.holeToMap(h)
    if (map.length !== h.rows || map.some((row) => row.length !== h.cols)) fail(label + " map not rectangular")
  }
}

const rng = E.mulberry32(0x4f6d6150)
const fuzzBase = JSON.parse(JSON.stringify(courseOf([hole(4, 4)])))

function mutate(doc) {
  const roll = rng()
  const h = doc.holes && doc.holes[0]
  if (roll < 0.08) doc.version = rng() < 0.5 ? 2 : "1"
  else if (roll < 0.14) doc.name = rng() < 0.5 ? TOKEN + "/" : TOKEN + "\n"
  else if (roll < 0.2) doc.author = "A\t" + TOKEN
  else if (roll < 0.26 && h) h.name = TOKEN + "\r"
  else if (roll < 0.34 && h && h.map) {
    const r = Math.floor(rng() * h.map.length)
    if (rng() < 0.5) h.map[r] = h.map[r] + "."
    else {
      const chars = ".FRSW# TCX?" + TOKEN.slice(0, 4)
      const row = h.map[r].split("")
      row[Math.floor(rng() * row.length)] = chars.charAt(Math.floor(rng() * chars.length))
      h.map[r] = row.join("")
    }
  } else if (roll < 0.42 && h) {
    const bag = [NaN, Infinity, 1e20, null, "x", -3, 9]
    if (!h.heights) h.heights = [0, 0, 0, 0]
    h.heights[Math.floor(rng() * h.heights.length)] = bag[Math.floor(rng() * bag.length)]
  } else if (roll < 0.5 && h) {
    h.tee = { x: rng() * 40 - 5, y: rng() * 40 - 5 }
    h.cup = { x: rng() * 8, y: rng() * 8 }
  } else if (roll < 0.56) {
    const n = Math.floor(rng() * 22)
    doc.holes = []
    for (let i = 0; i < n; i++) doc.holes.push(JSON.parse(JSON.stringify(fuzzBase.holes[0])))
  } else if (roll < 0.62) doc.holes = rng() < 0.5 ? TOKEN : { not: "array" }
  else if (roll < 0.68 && h) {
    let node = TOKEN
    const depth = 10 + Math.floor(rng() * 8)
    for (let i = 0; i < depth; i++) node = { k: node }
    h.deep = node
  } else if (roll < 0.74) delete doc.version
  else if (roll < 0.8 && h) h.map = "not-a-map"
  else if (roll < 0.86) doc[TOKEN] = { nested: [1, TOKEN, null] }
  else if (h) h.par = rng() < 0.3 ? NaN : Math.floor(rng() * 20)
  doc.echo = TOKEN
}

let fuzzN = 0
for (let i = 0; i < 10000; i++) {
  const doc = JSON.parse(JSON.stringify(fuzzBase))
  mutate(doc)
  let input
  try {
    input = JSON.stringify(doc)
  } catch (e) {
    input = doc
  }
  const got = safeParse(input)
  fuzzN++
  if (got.threw) {
    fail("fuzz threw at " + i + " " + got.error)
    break
  }
  if (got.result && got.result.ok) checkSuccess(got.result, "fuzz " + i)
  else if (!got.result || typeof got.result.error !== "string") fail("fuzz " + i + " empty error")
  else noEcho(got.result.error, "fuzz " + i)
}

function randVal(depth) {
  const k = rng()
  if (depth > 6 || k < 0.3) {
    const bag = [null, 0, 1, -1, 1e20, TOKEN, "", true, false, "X", "/", "\n"]
    return bag[Math.floor(rng() * bag.length)]
  }
  if (k < 0.62) {
    const n = Math.floor(rng() * 4)
    const arr = []
    for (let i = 0; i < n; i++) arr.push(randVal(depth + 1))
    return arr
  }
  const obj = {}
  const n = Math.floor(rng() * 4)
  const keys = ["version", "name", "holes", "map", "constructor", "prototype", "a", TOKEN]
  for (let i = 0; i < n; i++) obj[keys[Math.floor(rng() * keys.length)] + i] = randVal(depth + 1)
  return obj
}

for (let i = 0; i < 1000; i++) {
  const value = i % 5 === 0 ? randVal(0) : JSON.parse(JSON.stringify(fuzzBase))
  if (value && typeof value === "object" && !Array.isArray(value)) value.echo = TOKEN
  let input = value
  try {
    input = JSON.stringify(value)
  } catch (e) {
    input = value
  }
  if (typeof input === "string" && input.indexOf(TOKEN) === -1) input += TOKEN
  const got = safeParse(input)
  fuzzN++
  if (got.threw) {
    fail("random threw at " + i + " " + got.error)
    break
  }
  if (got.result && got.result.ok) checkSuccess(got.result, "random " + i)
  else if (got.result) noEcho(got.result.error, "random " + i)
  else fail("random " + i + " no result")
}

assert(Object.prototype.pollutedMarker === undefined, "fuzz polluted Object.prototype")
assert(fuzzN >= 11000, "fuzz count " + fuzzN)

if (failed) {
  console.error("FAIL course-parse " + failed + " passed " + passed)
  process.exit(1)
}
console.log("PASS course-parse " + passed + " fuzz " + fuzzN)
