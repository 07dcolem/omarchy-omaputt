// Course import and export. The only code that interprets course JSON.
// Builds fresh objects. Unknown keys are dropped. Errors are fixed strings.
.pragma library
var OmaCourse = (function () {
  var MAX_BYTES = 240000
  var MAX_HOLES = 18
  var MAX_COLS = 24
  var MAX_ROWS = 32
  var MIN_COLS = 4
  var MIN_ROWS = 4
  var MAX_DEPTH = 12
  var COURSE_NAME = 32
  var HOLE_NAME = 42
  var AUTHOR_NAME = 32
  var CHAR_TO_SURF = {
    ".": "green",
    "F": "fairway",
    "R": "rough",
    "S": "sand",
    "W": "water",
    "#": "wall",
    " ": "void",
    "T": "green",
    "C": "green",
    "H": "green"
  }
  var SURF_TO_CHAR = {
    green: ".", fairway: "F", rough: "R", sand: "S", water: "W", wall: "#", void: " "
  }
  var PLAYABLE = { green: 1, fairway: 1, rough: 1, sand: 1 }
  var ERRORS = {
    empty: "Empty course.",
    large: "Course is too large.",
    json: "Course is not valid JSON.",
    object: "Course must be an object.",
    version: "Course needs version 1.",
    none: "Course has no holes.",
    many: "Course has too many holes.",
    hole: "Hole is not an object.",
    small: "Hole map is too small.",
    big: "Hole map is too large.",
    ragged: "Hole map rows differ in length.",
    tile: "Hole map has an unknown tile.",
    map: "Hole needs a map.",
    heights: "Hole heights do not match the map.",
    heightval: "Hole heights are not valid.",
    numbers: "Hole numbers are not valid.",
    tee: "Hole needs a tee on a playable tile.",
    cup: "Hole needs a cup on a playable tile.",
    cname: "Course name is not valid.",
    hname: "Hole name is not valid.",
    author: "Author name is not valid.",
    deep: "Course is nested too deeply.",
    read: "Could not read that course."
  }

  function fail(code) { return { ok: false, error: ERRORS[code] || ERRORS.read } }

  function depthOf(value, depth) {
    if (depth > MAX_DEPTH) return depth
    if (!value || typeof value !== "object") return depth
    var max = depth
    var keys = Object.keys(value)
    for (var i = 0; i < keys.length; i++) {
      var d = depthOf(value[keys[i]], depth + 1)
      if (d > max) max = d
      if (max > MAX_DEPTH) return max
    }
    return max
  }

  function own(obj) {
    var out = Object.create(null)
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out
    var keys = Object.keys(obj)
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i]
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue
      out[k] = obj[k]
    }
    return out
  }

  function badNameChars(s) {
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i)
      if (c === 47 || c === 9 || c === 10 || c === 13) return true
      if (c < 32 || c === 127) return true
    }
    return false
  }

  // Trim, reject forbidden characters, then cap. Empty becomes the fallback.
  function cleanName(value, cap, fallback, err) {
    if (value === undefined || value === null || value === "") return { ok: true, value: fallback }
    if (typeof value !== "string") return fail(err)
    if (value.length > 256) return fail(err)
    if (badNameChars(value)) return fail(err)
    var trimmed = value.trim()
    if (!trimmed) return { ok: true, value: fallback }
    if (badNameChars(trimmed)) return fail(err)
    if (trimmed.length > cap) trimmed = trimmed.slice(0, cap)
    return { ok: true, value: trimmed }
  }

  function finiteNumber(value) {
    return typeof value === "number" && Number.isFinite(value)
  }

  // Out-of-range numbers are rejected. Callers must not clamp them into range.
  function inRange(value, lo, hi) {
    return finiteNumber(value) && value >= lo && value <= hi
  }

  function wholeNumber(value) {
    return finiteNumber(value) && Math.floor(value) === value
  }

  function playableAt(surfaces, cols, rows, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false
    if (x < 0 || y < 0 || x >= cols || y >= rows) return false
    var c = Math.floor(x)
    var r = Math.floor(y)
    return !!PLAYABLE[surfaces[r * cols + c]]
  }

  function parseHeights(raw, cols, rows) {
    var n = cols * rows
    if (raw === undefined || raw === null) {
      var zeros = []
      for (var z = 0; z < n; z++) zeros.push(0)
      return { ok: true, heights: zeros }
    }
    if (!Array.isArray(raw)) return fail("heightval")
    if (raw.length === 0) return fail("heights")
    var flat = []
    if (typeof raw[0] === "number") {
      if (raw.length !== n) return fail("heights")
      for (var i = 0; i < raw.length; i++) {
        if (!inRange(raw[i], -1.5, 8)) return fail("heightval")
        flat.push(raw[i])
      }
      return { ok: true, heights: flat }
    }
    if (Array.isArray(raw[0])) {
      if (raw.length !== rows) return fail("heights")
      for (var r = 0; r < raw.length; r++) {
        var row = raw[r]
        if (!Array.isArray(row) || row.length !== cols) return fail("heights")
        for (var c = 0; c < row.length; c++) {
          if (!inRange(row[c], -1.5, 8)) return fail("heightval")
          flat.push(row[c])
        }
      }
      return { ok: true, heights: flat }
    }
    if (typeof raw[0] === "string") {
      if (raw.length !== rows) return fail("heights")
      for (var rs = 0; rs < raw.length; rs++) {
        var line = raw[rs]
        if (typeof line !== "string" || line.length !== cols) return fail("heights")
        for (var cs = 0; cs < line.length; cs++) {
          var ch = line.charAt(cs)
          if (ch < "0" || ch > "8") return fail("heightval")
          flat.push(Number(ch))
        }
      }
      return { ok: true, heights: flat }
    }
    return fail("heightval")
  }

  function parseHole(raw, index) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("hole")
    if (depthOf(raw, 0) > MAX_DEPTH) return fail("deep")
    var o = own(raw)
    var named = cleanName(o.name, HOLE_NAME, "Hole " + (index + 1), "hname")
    if (!named.ok) return named
    var par = 3
    if (o.par !== undefined) {
      if (!wholeNumber(o.par) || o.par < 1 || o.par > 8) return fail("numbers")
      par = o.par
    }
    var cols = 0
    var rows = 0
    var surfaces = null
    var tee = null
    var cup = null
    if (Array.isArray(o.map)) {
      if (o.map.length > MAX_ROWS + 1) return fail("big")
      rows = o.map.length
      if (rows < 1) return fail("map")
      if (typeof o.map[0] !== "string") return fail("ragged")
      cols = o.map[0].length
      if (rows < MIN_ROWS || cols < MIN_COLS) return fail("small")
      if (rows > MAX_ROWS || cols > MAX_COLS) return fail("big")
      surfaces = []
      for (var r = 0; r < rows; r++) {
        var line = o.map[r]
        if (typeof line !== "string" || line.length !== cols) return fail("ragged")
        for (var c = 0; c < cols; c++) {
          var ch = line.charAt(c)
          var s = CHAR_TO_SURF[ch]
          if (!s) return fail("tile")
          surfaces.push(s)
          if (ch === "T") tee = { x: c + 0.5, y: r + 0.5 }
          if (ch === "C" || ch === "H") cup = { x: c + 0.5, y: r + 0.5 }
        }
      }
    }
    if (!surfaces && Array.isArray(o.surfaces)) {
      if (o.surfaces.length > (MAX_COLS * MAX_ROWS)) return fail("big")
      var list = []
      for (var i = 0; i < o.surfaces.length; i++) {
        var cell = o.surfaces[i]
        if (typeof cell !== "string" || !SURF_TO_CHAR[cell]) return fail("tile")
        list.push(cell)
      }
      if (Number.isInteger(o.cols) && Number.isInteger(o.rows)) {
        cols = o.cols
        rows = o.rows
      }
      if (!cols || !rows) return fail("map")
      if (cols < MIN_COLS || rows < MIN_ROWS) return fail("small")
      if (cols > MAX_COLS || rows > MAX_ROWS) return fail("big")
      if (list.length !== cols * rows) return fail("heights")
      surfaces = list
    }
    if (!surfaces || !cols || !rows) return fail("map")
    var heights = parseHeights(o.heights, cols, rows)
    if (!heights.ok) return heights
    if (o.tee !== undefined) {
      if (!o.tee || typeof o.tee !== "object" || Array.isArray(o.tee)) return fail("tee")
      var t = own(o.tee)
      if (!finiteNumber(t.x) || !finiteNumber(t.y)) return fail("tee")
      tee = { x: t.x, y: t.y }
    }
    if (o.cup !== undefined) {
      if (!o.cup || typeof o.cup !== "object" || Array.isArray(o.cup)) return fail("cup")
      var u = own(o.cup)
      if (!finiteNumber(u.x) || !finiteNumber(u.y)) return fail("cup")
      cup = { x: u.x, y: u.y }
    }
    if (!tee || !playableAt(surfaces, cols, rows, tee.x, tee.y)) return fail("tee")
    if (!cup || !playableAt(surfaces, cols, rows, cup.x, cup.y)) return fail("cup")
    return {
      ok: true,
      hole: {
        id: "h" + (index + 1),
        name: named.value,
        par: par,
        cols: cols,
        rows: rows,
        surfaces: surfaces,
        heights: heights.heights,
        tee: { x: tee.x, y: tee.y },
        cup: { x: cup.x, y: cup.y },
        showpiece: false,
        ornament: ""
      }
    }
  }

  function courseFrom(name, author, holes) {
    if (!Array.isArray(holes)) return fail("none")
    if (!holes.length) return fail("none")
    if (holes.length > MAX_HOLES) return fail("many")
    var built = []
    for (var i = 0; i < holes.length; i++) {
      var h = parseHole(holes[i], i)
      if (!h.ok) return h
      built.push(h.hole)
    }
    return {
      ok: true,
      course: {
        version: 1,
        id: "",
        name: name,
        author: author,
        holes: built
      }
    }
  }

  function parseCourse(input) {
    try {
      var data = input
      if (typeof data === "string") {
        if (data.length > MAX_BYTES) return fail("large")
        var text = data.trim()
        if (!text) return fail("empty")
        if (text.length > MAX_BYTES) return fail("large")
        try { data = JSON.parse(text) }
        catch (e) { return fail("json") }
      } else if (data && typeof data === "object") {
        try {
          var encoded = JSON.stringify(data)
          if (encoded && encoded.length > MAX_BYTES) return fail("large")
        } catch (e2) { return fail("json") }
      }
      if (depthOf(data, 0) > MAX_DEPTH) return fail("deep")
      if (!data || typeof data !== "object" || Array.isArray(data)) return fail("object")
      var root = own(data)
      if (root.version !== 1) return fail("version")
      var name = cleanName(root.name, COURSE_NAME, "Course", "cname")
      if (!name.ok) return name
      var author = cleanName(root.author, AUTHOR_NAME, "Player", "author")
      if (!author.ok) return author
      if (Array.isArray(root.holes)) return courseFrom(name.value, author.value, root.holes)
      if (root.map || root.surfaces) return courseFrom(name.value, author.value, [root])
      return fail("none")
    } catch (err) {
      return fail("read")
    }
  }

  function round2(v) { return Math.round(v * 100) / 100 }

  function holeToMap(h) {
    var rows = []
    var tc = Math.floor(h.tee.x)
    var tr = Math.floor(h.tee.y)
    var cc = Math.floor(h.cup.x)
    var cr = Math.floor(h.cup.y)
    for (var r = 0; r < h.rows; r++) {
      var line = ""
      for (var c = 0; c < h.cols; c++) {
        if (c === cc && r === cr) line += "C"
        else if (c === tc && r === tr) line += "T"
        else line += SURF_TO_CHAR[h.surfaces[r * h.cols + c]] || " "
      }
      rows.push(line)
    }
    return rows
  }

  function courseToJson(course) {
    var holes = []
    for (var i = 0; i < course.holes.length; i++) {
      var h = course.holes[i]
      var heights = []
      for (var k = 0; k < h.heights.length; k++) heights.push(round2(h.heights[k]))
      holes.push({
        name: h.name,
        par: h.par,
        cols: h.cols,
        rows: h.rows,
        surfaces: h.surfaces.slice(),
        heights: heights,
        tee: { x: round2(h.tee.x), y: round2(h.tee.y) },
        cup: { x: round2(h.cup.x), y: round2(h.cup.y) },
        map: holeToMap(h)
      })
    }
    return JSON.stringify({
      version: 1,
      name: course.name,
      author: course.author,
      holes: holes
    })
  }

  function cloneHole(h) {
    return {
      id: h.id,
      name: h.name,
      par: h.par,
      cols: h.cols,
      rows: h.rows,
      surfaces: h.surfaces.slice(),
      heights: h.heights.slice(),
      tee: { x: h.tee.x, y: h.tee.y },
      cup: { x: h.cup.x, y: h.cup.y },
      ornament: h.ornament || "",
      showpiece: !!h.showpiece
    }
  }

  function cloneCourse(c) {
    var holes = []
    for (var i = 0; i < c.holes.length; i++) holes.push(cloneHole(c.holes[i]))
    return {
      version: 1,
      id: c.id,
      name: c.name,
      author: c.author,
      windForward: !!c.windForward,
      holes: holes
    }
  }

  function newId(rng) {
    var alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
    var roll = rng || Math.random
    var s = ""
    for (var i = 0; i < 12; i++) s += alphabet.charAt(Math.floor(roll() * alphabet.length))
    return s
  }

  return {
    MAX_BYTES: MAX_BYTES,
    MAX_HOLES: MAX_HOLES,
    MAX_COLS: MAX_COLS,
    MAX_ROWS: MAX_ROWS,
    MIN_COLS: MIN_COLS,
    MIN_ROWS: MIN_ROWS,
    COURSE_NAME: COURSE_NAME,
    HOLE_NAME: HOLE_NAME,
    AUTHOR_NAME: AUTHOR_NAME,
    ERRORS: ERRORS,
    parse: parseCourse,
    courseToJson: courseToJson,
    cloneHole: cloneHole,
    cloneCourse: cloneCourse,
    newId: newId,
    holeToMap: holeToMap
  }
})()
if (typeof module !== "undefined") module.exports = OmaCourse
