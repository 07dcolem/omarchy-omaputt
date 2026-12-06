// Desktop motion curves and hole-transition timing. No QML imports.
// Hyprland speed is duration in deciseconds (3.28 is 328 ms). The numbers
// below are the live Omarchy window, fade, border, and workspace curves.
// ES5 so the same file loads under QML ".pragma library" and under node.
.pragma library
var OmaMotion = (function () {
  var EASE_OUT_QUINT = [0.23, 1.00, 0.32, 1.00]
  var ALMOST_LINEAR = [0.50, 0.50, 0.75, 1.00]
  var LINEAR = [0.00, 0.00, 1.00, 1.00]
  var WORKSPACE = [0.00, 0.75, 0.15, 1.00]

  var WINDOWS_IN_MS = 328
  var WINDOWS_OUT_MS = 119
  var WINDOWS_MOVE_MS = 303
  var FADE_IN_MS = 138
  var FADE_OUT_MS = 117
  var BORDER_MS = 431
  var POP_SCALE = 0.87
  // Out runs 119 ms. In is 328 ms and starts at 72 ms, so they overlap and
  // the pair ends at 400 ms.
  var POP_MS = 400
  var POP_IN_AT = 72
  // windowsMove is 303 ms. Stretched so the two columns read as one slide
  // and the whole change stays inside 0.4–0.7 s.
  var SCROLL_MS = 480
  var SPLIT_MS = 431
  var RETILE_MS = 431
  var WORKSPACE_MS = 500
  var MENU_OPEN_MS = 328
  var MENU_CLOSE_MS = 200

  var EFFECTS = ["pop", "scroll", "split", "retile", "workspace"]

  function clamp01(v) {
    if (v < 0) return 0
    if (v > 1) return 1
    return v
  }

  function bez(t, a, b) {
    var u = 1 - t
    return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t
  }

  function bezDeriv(t, a, b) {
    var u = 1 - t
    return 3 * u * u * a + 6 * u * t * (b - a) + 3 * t * t * (1 - b)
  }

  function makeEase(x1, y1, x2, y2) {
    if (x1 === 0 && y1 === 0 && x2 === 1 && y2 === 1) {
      return function (x) { return clamp01(x) }
    }
    return function (x) {
      if (x <= 0) return 0
      if (x >= 1) return 1
      var t = x
      var i
      for (i = 0; i < 8; i++) {
        var dx = bez(t, x1, x2) - x
        if (dx > -1e-6 && dx < 1e-6) break
        var slope = bezDeriv(t, x1, x2)
        if (slope > -1e-6 && slope < 1e-6) break
        t = t - dx / slope
        if (t < 0) t = 0
        else if (t > 1) t = 1
      }
      if (bez(t, x1, x2) - x > 1e-4 || x - bez(t, x1, x2) > 1e-4) {
        var lo = 0
        var hi = 1
        for (i = 0; i < 22; i++) {
          var mid = (lo + hi) / 2
          if (bez(mid, x1, x2) < x) lo = mid
          else hi = mid
        }
        t = (lo + hi) / 2
      }
      return bez(t, y1, y2)
    }
  }

  var curves = {
    easeOutQuint: makeEase(EASE_OUT_QUINT[0], EASE_OUT_QUINT[1], EASE_OUT_QUINT[2], EASE_OUT_QUINT[3]),
    almostLinear: makeEase(ALMOST_LINEAR[0], ALMOST_LINEAR[1], ALMOST_LINEAR[2], ALMOST_LINEAR[3]),
    linear: makeEase(LINEAR[0], LINEAR[1], LINEAR[2], LINEAR[3]),
    workspace: makeEase(WORKSPACE[0], WORKSPACE[1], WORKSPACE[2], WORKSPACE[3])
  }

  function sample(name, x) {
    var fn = curves[name] || curves.linear
    return fn(clamp01(x))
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

  function effectSeed(courseId, holeIndex, roundSeed) {
    return hashSeed(String(courseId) + "#" + (holeIndex | 0) + "#" + (roundSeed >>> 0))
  }

  function pickEffect(seed, previous) {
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

  function effectDuration(name) {
    if (name === "pop") return POP_MS
    if (name === "scroll") return SCROLL_MS
    if (name === "split") return SPLIT_MS
    if (name === "retile") return RETILE_MS
    if (name === "workspace") return WORKSPACE_MS
    return POP_MS
  }

  function animationsWanted(settings, reduceMotion) {
    if (reduceMotion) return false
    if (settings && settings.animations === false) return false
    return true
  }

  function popFrame(elapsed) {
    var outU = sample("linear", clamp01(elapsed / WINDOWS_OUT_MS))
    var fadeOutU = sample("almostLinear", clamp01(elapsed / FADE_OUT_MS))
    var inElapsed = elapsed - POP_IN_AT
    var inU = inElapsed <= 0 ? 0 : sample("easeOutQuint", clamp01(inElapsed / WINDOWS_IN_MS))
    var fadeInU = inElapsed <= 0 ? 0 : sample("almostLinear", clamp01(inElapsed / FADE_IN_MS))
    return {
      kind: "pop",
      outScale: 1 + (POP_SCALE - 1) * outU,
      outOpacity: elapsed >= FADE_OUT_MS ? 0 : (1 - fadeOutU),
      inScale: POP_SCALE + (1 - POP_SCALE) * inU,
      inOpacity: fadeInU,
      shift: 0,
      count: 1,
      gap: 0,
      blend: 1,
      nudge: 0,
      border: 0
    }
  }

  function slideFrame(kind, elapsed, dur, curve) {
    var u = sample(curve, clamp01(elapsed / dur))
    return {
      kind: kind,
      shift: u,
      outScale: 1,
      outOpacity: 1,
      inScale: 1,
      inOpacity: 1,
      count: 1,
      gap: 0,
      blend: 1,
      nudge: 0,
      border: 0
    }
  }

  function splitFrame(elapsed) {
    var u = sample("easeOutQuint", clamp01(elapsed / SPLIT_MS))
    var count = 1
    var gap = 0
    var border = 1
    if (u < 0.18) {
      count = 1
      gap = 0
      border = u / 0.18
    } else if (u < 0.42) {
      count = 2
      gap = (u - 0.18) / 0.24
      border = 1
    } else if (u < 0.70) {
      count = 4
      gap = 1
      border = 1
    } else {
      count = 4
      gap = 1 - (u - 0.70) / 0.30
      border = gap
    }
    return {
      kind: "split",
      shift: 0,
      outScale: 1,
      outOpacity: 0,
      inScale: 1,
      inOpacity: 0,
      count: count,
      gap: gap,
      blend: 1,
      nudge: 0,
      border: border
    }
  }

  function retileFrame(elapsed) {
    var u = sample("easeOutQuint", clamp01(elapsed / RETILE_MS))
    var gap = 0
    var blend = 0
    var nudge = 0
    var border = 1
    if (u < 0.28) {
      gap = u / 0.28
      blend = 0
      nudge = 0
      border = 1
    } else if (u < 0.72) {
      var mid = (u - 0.28) / 0.44
      gap = 1
      blend = mid
      nudge = Math.sin(mid * Math.PI)
      border = 1
    } else {
      var k = (u - 0.72) / 0.28
      gap = 1 - k
      blend = 1
      nudge = 0
      border = gap
    }
    return {
      kind: "retile",
      shift: 0,
      outScale: 1,
      outOpacity: 0,
      inScale: 1,
      inOpacity: 0,
      count: 4,
      gap: gap,
      blend: blend,
      nudge: nudge,
      border: border
    }
  }

  function frame(name, elapsed) {
    var t = elapsed > 0 ? elapsed : 0
    if (name === "scroll") return slideFrame("scroll", t, SCROLL_MS, "easeOutQuint")
    if (name === "workspace") return slideFrame("workspace", t, WORKSPACE_MS, "workspace")
    if (name === "split") return splitFrame(t)
    if (name === "retile") return retileFrame(t)
    return popFrame(t)
  }

  function menuOpen(elapsed) {
    var u = sample("easeOutQuint", clamp01(elapsed / MENU_OPEN_MS))
    var fade = sample("almostLinear", clamp01(elapsed / FADE_IN_MS))
    return {
      scale: POP_SCALE + (1 - POP_SCALE) * u,
      opacity: fade,
      done: elapsed >= MENU_OPEN_MS
    }
  }

  function menuClose(elapsed) {
    var u = sample("linear", clamp01(elapsed / MENU_CLOSE_MS))
    return {
      scale: 1 + (POP_SCALE - 1) * u,
      opacity: 1 - u,
      done: elapsed >= MENU_CLOSE_MS
    }
  }

  return {
    EFFECTS: EFFECTS,
    WINDOWS_IN_MS: WINDOWS_IN_MS,
    WINDOWS_OUT_MS: WINDOWS_OUT_MS,
    WINDOWS_MOVE_MS: WINDOWS_MOVE_MS,
    FADE_IN_MS: FADE_IN_MS,
    FADE_OUT_MS: FADE_OUT_MS,
    BORDER_MS: BORDER_MS,
    POP_SCALE: POP_SCALE,
    POP_MS: POP_MS,
    POP_IN_AT: POP_IN_AT,
    SCROLL_MS: SCROLL_MS,
    SPLIT_MS: SPLIT_MS,
    RETILE_MS: RETILE_MS,
    WORKSPACE_MS: WORKSPACE_MS,
    MENU_OPEN_MS: MENU_OPEN_MS,
    MENU_CLOSE_MS: MENU_CLOSE_MS,
    sample: sample,
    effectSeed: effectSeed,
    pickEffect: pickEffect,
    effectDuration: effectDuration,
    animationsWanted: animationsWanted,
    frame: frame,
    menuOpen: menuOpen,
    menuClose: menuClose
  }
})()
if (typeof module !== "undefined") module.exports = OmaMotion
