// Course-title intro. No QML imports.
// Seven terminal-style reveals, drawn by the view from introFrame.
// ES5 so the same file loads under QML ".pragma library" and under node.
.pragma library
var OmaIntro = (function () {
  // Same easeOutQuint shape Motion.js uses for arrivals: fast start, soft land.
  function clamp01(v) {
    if (v < 0) return 0
    if (v > 1) return 1
    return v
  }

  function easeOutQuint(x) {
    var u = 1 - clamp01(x)
    return 1 - u * u * u * u * u
  }

  function mulberry32(seed) {
    var a = seed >>> 0
    return function () {
      a = (a + 0x6D2B79F5) | 0
      var t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  function hashSeed(text) {
    var h = 2166136261
    var s = String(text)
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 16777619)
    }
    return h >>> 0
  }

  var EFFECTS = ["decrypt", "beams", "rain", "burn", "swarm", "slide", "matrix"]
  var DURS = {
    decrypt: 2000,
    beams: 1800,
    rain: 2200,
    burn: 1900,
    swarm: 2400,
    slide: 1600,
    matrix: 2100
  }
  // Reveal finishes, the title holds, then the whole card fades.
  var REVEAL_AT = 0.68
  var FADE_AT = 0.84
  var GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789#$%*+=?"

  function effectDuration(name) {
    var dur = DURS[name]
    return dur > 0 ? dur : 2000
  }

  function introSeed(courseId, roundSeed) {
    return hashSeed(String(courseId) + "#intro#" + (roundSeed >>> 0))
  }

  function pickIntro(seed, previous) {
    var rng = mulberry32(typeof seed === "number" ? (seed >>> 0) : hashSeed(String(seed)))
    var n = EFFECTS.length
    var i = Math.floor(rng() * n)
    if (i < 0) i = 0
    if (i >= n) i = n - 1
    if (EFFECTS[i] === previous) {
      var step = 1 + Math.floor(rng() * (n - 1))
      if (step < 1) step = 1
      if (step > n - 1) step = n - 1
      i = (i + step) % n
    }
    return EFFECTS[i]
  }

  function courseLine(holeCount, parSum) {
    var n = holeCount | 0
    if (n < 0) n = 0
    var par = parSum | 0
    if (par < 0) par = 0
    var holes = n === 1 ? "1 hole" : (String(n) + " holes")
    return holes + ", par " + par
  }

  function courseStats(course) {
    var holes = 0
    var par = 0
    var title = ""
    if (course && course.holes && course.holes.length) {
      holes = course.holes.length
      for (var i = 0; i < holes; i++) par += (course.holes[i].par | 0)
    }
    if (course && course.name) title = String(course.name)
    return { title: title, holes: holes, par: par, sub: courseLine(holes, par) }
  }

  function glyphAt(seed, i, elapsed) {
    var tick = Math.floor((elapsed > 0 ? elapsed : 0) / 45)
    var h = hashSeed(String(seed >>> 0) + ":" + i + ":" + tick)
    return GLYPHS.charAt(h % GLYPHS.length)
  }

  function unit(seed, i, salt) {
    return (hashSeed(String(seed >>> 0) + "#" + salt + "#" + i) % 10000) / 10000
  }

  function ranks(n, seed) {
    var idx = []
    var i
    for (i = 0; i < n; i++) idx.push(i)
    var rng = mulberry32((seed >>> 0) ^ 0x9E3779B9)
    for (i = n - 1; i > 0; i--) {
      var k = Math.floor(rng() * (i + 1))
      if (k < 0) k = 0
      if (k > i) k = i
      var tmp = idx[i]
      idx[i] = idx[k]
      idx[k] = tmp
    }
    var rank = []
    for (i = 0; i < n; i++) rank[idx[i]] = i
    return rank
  }

  function approach(p, gate) {
    var start = gate - 0.22
    if (start < 0) start = 0
    if (p >= gate) return 1
    if (p <= start || gate <= start) return 0
    return (p - start) / (gate - start)
  }

  function blank(ch) {
    return {
      ch: ch,
      glyph: ch,
      opacity: 0,
      dx: 0,
      dy: 0,
      hot: 0,
      settled: true,
      scale: 1,
      trail: []
    }
  }

  function finish(ch) {
    return {
      ch: ch,
      glyph: ch,
      opacity: 1,
      dx: 0,
      dy: 0,
      hot: 0,
      settled: true,
      scale: 1,
      trail: []
    }
  }

  function buildCells(text, effect, p, seed, salt, elapsed) {
    var s = String(text || "")
    var n = s.length
    var out = []
    var order = effect === "decrypt" ? ranks(n, (seed >>> 0) ^ (salt * 131)) : null
    var i
    for (i = 0; i < n; i++) {
      var ch = s.charAt(i)
      if (ch === " ") {
        out.push(blank(" "))
        continue
      }
      var x = n > 1 ? (i + 0.5) / n : 0.5
      var gate = x * 0.9
      if (effect === "decrypt") gate = 0.04 + (order[i] / Math.max(1, n)) * 0.9
      else if (effect === "beams") gate = 0.5 + x * 0.46
      else if (effect === "rain") gate = 0.18 + ((i * 3 + salt) % 7) / 7 * 0.74
      else if (effect === "burn") gate = 0.06 + x * 0.86
      else if (effect === "swarm") gate = 0.2 + unit(seed, i + salt * 17, 4) * 0.72
      else if (effect === "slide") gate = 0.28 + (i % 7) * 0.09
      else if (effect === "matrix") gate = 0.22 + ((i + salt) % 5) / 5 * 0.74
      if (gate < 0.02) gate = 0.02
      if (gate > 0.96) gate = 0.96
      if (p >= 1 || p >= gate) {
        out.push(finish(ch))
        continue
      }
      var local = easeOutQuint(approach(p, gate))
      var cell = {
        ch: ch,
        glyph: glyphAt(seed ^ salt, i, elapsed),
        opacity: 0.35 + 0.6 * local,
        dx: 0,
        dy: 0,
        hot: 0,
        settled: false,
        scale: 1,
        trail: []
      }
      if (effect === "decrypt") {
        cell.opacity = 0.55 + 0.4 * local
      } else if (effect === "beams") {
        if (Math.abs((p < 0.5 ? p / 0.5 : 1) - x) < 0.09) cell.hot = 1
        if (p >= 0.5 && Math.abs((p - 0.5) / 0.5 - x) < 0.09) cell.hot = 1
        cell.glyph = local > 0.65 ? ch : cell.glyph
      } else if (effect === "rain") {
        cell.dy = -(1.15 + (i % 5) * 0.32) * (1 - local)
        cell.opacity = 0.25 + 0.75 * local
        if (local > 0.82) cell.glyph = ch
      } else if (effect === "burn") {
        cell.hot = Math.abs(p - x) < 0.08 ? 1 : 0.15
        cell.opacity = 0.2 + 0.75 * local
        if (p > x) cell.glyph = ch
      } else if (effect === "swarm") {
        var sx = (unit(seed, i + salt, 1) - 0.5) * 3.4
        var sy = (unit(seed, i + salt, 2) - 0.45) * 2.6
        var wob = Math.sin(p * 7.5 + i * 1.3 + salt) * (1 - local) * 0.42
        cell.dx = sx * (1 - local) + wob
        cell.dy = sy * (1 - local)
        cell.opacity = 0.4 + 0.6 * local
      } else if (effect === "slide") {
        var dir = ((i + salt) % 2 === 0) ? -1 : 1
        cell.dx = dir * (1.45 + (i % 3) * 0.18) * (1 - local)
        cell.glyph = ch
        cell.opacity = 0.3 + 0.7 * local
      } else {
        var head = -1.65 * (1 - local)
        cell.dy = head
        cell.hot = 0.85
        var trail = []
        var t
        for (t = 1; t <= 4; t++) {
          trail.push({
            glyph: glyphAt(seed ^ (salt + 3), i + t * 11, elapsed),
            dy: head - t * 0.52,
            opacity: 0.5 - t * 0.09
          })
        }
        cell.trail = trail
      }
      out.push(cell)
    }
    return out
  }

  function layerOf(u) {
    if (u <= FADE_AT) return 1
    var f = (u - FADE_AT) / (1 - FADE_AT)
    return 1 - easeOutQuint(clamp01(f))
  }

  function introFrame(effect, elapsed, title, sub, seed) {
    var name = DURS[effect] ? effect : "decrypt"
    var dur = effectDuration(name)
    var t = elapsed > 0 ? elapsed : 0
    var u = t / dur
    if (u < 0) u = 0
    if (u > 1) u = 1
    var p = u / REVEAL_AT
    if (p > 1) p = 1
    var subP = (p - 0.15) / 0.85
    if (subP < 0) subP = 0
    if (subP > 1) subP = 1
    var useSeed = (typeof seed === "number" ? (seed >>> 0) : hashSeed(String(seed || 1))) || 1
    var beam = null
    var front = -1
    if (name === "beams" && p > 0.02 && p < 0.99) {
      beam = {
        show: true,
        across: p < 0.5 ? p / 0.5 : (p - 0.5) / 0.5,
        vertical: p >= 0.5
      }
    }
    if (name === "burn" && p > 0.02 && p < 0.99) front = p
    return {
      effect: name,
      elapsed: t,
      dur: dur,
      done: t >= dur,
      u: u,
      layer: layerOf(u),
      scrim: 0.9,
      title: buildCells(title, name, p, useSeed, 1, t),
      sub: buildCells(sub, name, subP, useSeed, 2, t),
      beam: beam,
      front: front
    }
  }

  function titleSettled(frame) {
    var cells = frame && frame.title
    if (!cells || !cells.length) return false
    var any = false
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i]
      if (!c || c.ch === " ") continue
      any = true
      if (c.glyph !== c.ch || !c.settled) return false
      if (!(c.opacity >= 0.99)) return false
      if (Math.abs(c.dx) > 0.02 || Math.abs(c.dy) > 0.02) return false
    }
    return any
  }

  function lineSettled(cells, text) {
    if (!cells) return false
    var shown = ""
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i]
      if (!c || c.glyph !== c.ch || !c.settled) return false
      if (c.ch !== " " && !(c.opacity >= 0.99)) return false
      if (Math.abs(c.dx || 0) > 0.02 || Math.abs(c.dy || 0) > 0.02) return false
      shown += c.ch
    }
    return shown === String(text || "")
  }

  function charW(ch, px) {
    if (ch === " ") return px * 0.34
    if (ch === "…" || ch === "." || ch === "," || ch === ":" ) return px * 0.4
    if ("ilIjt1|".indexOf(ch) >= 0) return px * 0.36
    if ("mwMW@#%&".indexOf(ch) >= 0) return px * 0.86
    return px * 0.62
  }

  function lineWidth(cells, px) {
    var w = 0
    for (var i = 0; i < cells.length; i++) w += charW(cells[i].ch, px)
    return w
  }

  function wrapCells(cells, maxWidth, px) {
    var lines = []
    var cur = []
    var w = 0
    for (var i = 0; i < cells.length; i++) {
      var cw = charW(cells[i].ch, px)
      if (cur.length && w + cw > maxWidth) {
        lines.push(cur)
        cur = []
        w = 0
        if (cells[i].ch === " ") continue
      }
      cur.push(cells[i])
      w += cw
    }
    if (cur.length) lines.push(cur)
    if (!lines.length) lines.push([])
    return lines
  }

  function ellipsize(cells, maxWidth, px) {
    var ell = {
      ch: "…",
      glyph: "…",
      opacity: 1,
      dx: 0,
      dy: 0,
      hot: 0,
      settled: true,
      scale: 1,
      trail: []
    }
    var out = []
    var w = charW("…", px)
    for (var i = 0; i < cells.length; i++) {
      var cw = charW(cells[i].ch, px)
      if (w + cw > maxWidth && out.length) break
      out.push(cells[i])
      w += cw
    }
    if (lineWidth(out, px) + charW("…", px) > maxWidth && out.length) out.pop()
    out.push(ell)
    return out
  }

  // Fit a title into the stage width. Two lines before an ellipsis.
  function placeTitle(cells, maxWidth, startPx, minPx, maxLines) {
    var src = cells || []
    var px = startPx | 0
    var min = minPx | 0
    if (min < 8) min = 8
    if (px < min) px = min
    if (px > 72) px = 72
    var linesWanted = maxLines === 1 ? 1 : 2
    var width = maxWidth > 8 ? maxWidth : 8
    var lines = wrapCells(src, width, px)
    var guard = 0
    while (guard++ < 48) {
      var tooMany = lines.length > linesWanted
      var tooWide = false
      for (var i = 0; i < lines.length; i++) {
        if (lineWidth(lines[i], px) > width + 0.5) tooWide = true
      }
      if (!tooMany && !tooWide) break
      if (px <= min) break
      px -= 1
      lines = wrapCells(src, width, px)
    }
    var ellipsis = false
    if (lines.length > linesWanted) {
      var merged = []
      var li
      for (li = linesWanted - 1; li < lines.length; li++) {
        for (var ci = 0; ci < lines[li].length; ci++) merged.push(lines[li][ci])
      }
      lines = lines.slice(0, linesWanted - 1)
      lines.push(ellipsize(merged, width, px))
      ellipsis = true
    } else {
      for (var w = 0; w < lines.length; w++) {
        if (lineWidth(lines[w], px) > width + 0.5) {
          lines[w] = ellipsize(lines[w], width, px)
          ellipsis = true
        }
      }
    }
    var placed = []
    for (var L = 0; L < lines.length; L++) {
      var lw = lineWidth(lines[L], px)
      var x = (width - lw) / 2
      if (x < 0) x = 0
      var row = []
      for (var c = 0; c < lines[L].length; c++) {
        row.push({ cell: lines[L][c], x: x })
        x += charW(lines[L][c].ch, px)
      }
      placed.push({ cells: row, width: lw })
    }
    return { px: px, lines: placed, ellipsis: ellipsis, width: width }
  }

  return {
    EFFECTS: EFFECTS,
    REVEAL_AT: REVEAL_AT,
    FADE_AT: FADE_AT,
    effectDuration: effectDuration,
    introSeed: introSeed,
    pickIntro: pickIntro,
    courseLine: courseLine,
    courseStats: courseStats,
    introFrame: introFrame,
    titleSettled: titleSettled,
    lineSettled: lineSettled,
    placeTitle: placeTitle
  }
})()
if (typeof module !== "undefined") module.exports = OmaIntro
