// OmaPutt palette derivation: ONE pure function from theme roles to game colors.
// ES5 on purpose so the same file loads in QML (".pragma library") and in node.
// Math: OKLab/OKLCH for mixing and lightness steps, WCAG 2 ratios for guards.
.pragma library
var OmaPalette = (function () {
  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x) }
  function lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) }
  function unlin(c) { return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055 }
  function hex2rgb(h) {
    h = String(h || "").replace("#", "")
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null
    return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255]
  }
  function rgb2hex(r) {
    function p(v) { var s = Math.round(clamp(v, 0, 1) * 255).toString(16); return s.length < 2 ? "0" + s : s }
    return "#" + p(r[0]) + p(r[1]) + p(r[2])
  }
  function toLab(hex) {
    var c = hex2rgb(hex); if (!c) return null
    var r = lin(c[0]), g = lin(c[1]), b = lin(c[2])
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s]
  }
  function labToRgbRaw(L, a, b) {
    var l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3)
    var m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3)
    var s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3)
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
  }
  function inGamut(v) { return v[0] >= -0.0005 && v[0] <= 1.0005 && v[1] >= -0.0005 && v[1] <= 1.0005 && v[2] >= -0.0005 && v[2] <= 1.0005 }
  // OKLCH -> hex. Out of gamut: keep L and hue, reduce chroma (never clip channels).
  function lch(L, C, H) {
    L = clamp(L, 0, 1); C = Math.max(0, C)
    var hr = H * Math.PI / 180
    function at(c) { return labToRgbRaw(L, c * Math.cos(hr), c * Math.sin(hr)) }
    var v = at(C)
    if (!inGamut(v)) {
      var lo = 0, hi = C
      for (var i = 0; i < 18; i++) { var mid = (lo + hi) / 2; if (inGamut(at(mid))) lo = mid; else hi = mid }
      v = at(lo)
    }
    return rgb2hex([unlin(v[0]), unlin(v[1]), unlin(v[2])])
  }
  function toLch(hex) {
    var lab = toLab(hex); if (!lab) return null
    var C = Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2])
    var H = Math.atan2(lab[2], lab[1]) * 180 / Math.PI; if (H < 0) H += 360
    return { L: lab[0], C: C, H: H }
  }
  function mix(a, b, t) { // in OKLab: no muddy midpoints, no hue detours
    var A = toLab(a), B = toLab(b)
    var L = A[0] + (B[0] - A[0]) * t, x = A[1] + (B[1] - A[1]) * t, y = A[2] + (B[2] - A[2]) * t
    var C = Math.sqrt(x * x + y * y), H = Math.atan2(y, x) * 180 / Math.PI
    return lch(L, C, H < 0 ? H + 360 : H)
  }
  function relLum(hex) {
    var c = hex2rgb(hex)
    return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
  }
  function ratio(a, b) {
    var x = relLum(a), y = relLum(b)
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  function dist(a, b) { // OKLab distance: "are these two surfaces visibly different"
    var A = toLab(a), B = toLab(b)
    return Math.sqrt((A[0] - B[0]) * (A[0] - B[0]) + (A[1] - B[1]) * (A[1] - B[1]) + (A[2] - B[2]) * (A[2] - B[2]))
  }
  function hueDist(h1, h2) { var d = Math.abs(h1 - h2) % 360; return d > 180 ? 360 - d : d }
  function withL(hex, L) { var k = toLch(hex); return lch(L, k.C, k.H) }
  function minRatio(c, against) { var m = 99; for (var i = 0; i < against.length; i++) m = Math.min(m, ratio(c, against[i])); return m }

  // Move only lightness (hue and chroma kept) until `c` holds `min` against every color in `against`.
  // Tries both directions, takes the smaller move. Returns {c, ok, ratio}.
  function ensure(c, against, min) {
    var m0 = minRatio(c, against)
    if (m0 >= min) return { c: c, ok: true, ratio: m0 }
    var k = toLch(c), best = null
    for (var dir = -1; dir <= 1; dir += 2) {
      for (var d = 0.02; d <= 1.0; d += 0.02) {
        var L = k.L + dir * d; if (L < 0 || L > 1) break
        var cand = lch(L, k.C, k.H)
        var r = minRatio(cand, against)
        if (r >= min) { if (!best || d < best.d) best = { d: d, c: cand, r: r }; break }
      }
    }
    if (best) return { c: best.c, ok: true, ratio: best.r }
    var ends = ["#000000", "#ffffff"], pick = ends[0], pr = minRatio(pick, against)
    var r2 = minRatio(ends[1], against); if (r2 > pr) { pick = ends[1]; pr = r2 }
    return { c: pick, ok: pr >= min, ratio: pr }
  }
  // Push `c` away from `from` in lightness until the OKLab distance is at least `minD`.
  function apart(c, from, minD, dirHint) {
    if (dist(c, from) >= minD) return c
    var k = toLch(c)
    for (var d = 0.015; d <= 0.5; d += 0.015) {
      var up = lch(k.L + d, k.C, k.H), dn = lch(k.L - d, k.C, k.H)
      var order = dirHint > 0 ? [up, dn] : [dn, up]
      for (var i = 0; i < 2; i++) if (dist(order[i], from) >= minD) return order[i]
    }
    return c
  }

  var CHROMA_MIN = 0.045 // below this a theme "color" is really a gray; do not borrow its hue
  var DEFAULTS = { background: "#101315", foreground: "#cacccc", urgent: "#a55555", warning: "#c4a35a" } // = Commons.Color defaults

  function chromatic(hex) { var k = hex && toLch(hex); return !!(k && k.C >= CHROMA_MIN) }
  function pickHue(order, roles, taken, minDist, preferRange, strict) {
    var pass = preferRange ? (strict ? [true] : [true, false]) : [false]
    for (var p = 0; p < pass.length; p++) for (var i = 0; i < order.length; i++) {
      var hex = roles[order[i]]; if (!chromatic(hex)) continue
      var h = toLch(hex).H
      if (pass[p] && !(h >= preferRange[0] && h <= preferRange[1])) continue
      var ok = true
      for (var t = 0; t < taken.length; t++) if (hueDist(h, taken[t]) < minDist) ok = false
      if (ok) return { role: order[i], hex: hex, H: h, C: toLch(hex).C }
    }
    return null
  }

  // roles: {background, foreground, accent, muted, red/urgent, yellow/warning, green, blue, cyan, magenta, orange}
  // Only background and foreground are required in spirit; every other role is optional.
  function derive(roles) {
    var r = {}, k
    for (k in roles) r[k] = roles[k]
    r.background = hex2rgb(r.background) ? r.background : DEFAULTS.background
    r.foreground = hex2rgb(r.foreground) ? r.foreground : DEFAULTS.foreground
    r.accent = hex2rgb(r.accent) ? r.accent : r.foreground
    r.muted = hex2rgb(r.muted) ? r.muted : mix(r.background, r.foreground, 0.35)
    r.red = r.red || r.urgent || DEFAULTS.urgent
    r.yellow = r.yellow || r.warning || DEFAULTS.warning
    var bg = r.background, fg = r.foreground
    var bgL = toLch(bg).L, dark = bgL < 0.6, s = dark ? 1 : -1
    function at(d) { return clamp(bgL + s * d, 0.06, 0.97) } // "d" = how far toward the foreground end

    // 1. Hues. Roles are NAMES, not meanings (hackerman's red is green; matte-black's green is amber;
    //    rose-pine's green is blue; white's are grays). So pick by actual hue, never by name alone.
    var turfSrc = pickHue(["green", "accent", "yellow", "blue", "cyan", "orange", "magenta", "red"], r, [], 0, null)
    var taken = turfSrc ? [turfSrc.H] : []
    var waterSrc = pickHue(["blue", "cyan", "magenta", "accent", "red", "orange", "yellow", "green"], r, taken, 45, [165, 325], true)   // water: cool hues only; otherwise neutral ripple, never an invented or off-meaning hue
    if (waterSrc) taken.push(waterSrc.H)
    var sandSrc = pickHue(["yellow", "orange", "brown", "accent", "red", "magenta"], r, taken, 35, [20, 110], true)     // sand: warm hues only; otherwise a neutral pale bunker
    if (sandSrc) taken.push(sandSrc.H)
    var flagSrc = pickHue(["red", "orange", "magenta", "accent", "yellow"], r, turfSrc ? [turfSrc.H] : [], 35, null)
    var fgH = toLch(fg).H

    function hueOf(src, fallbackH) { return src ? src.H : fallbackH }
    function chromaOf(src, scale, lo, hi) { return src ? clamp(src.C * scale, lo, hi) : 0 }

    // 2. Surfaces: lightness steps away from the background (dark: lighter, light: darker), hue/chroma from the theme.
    //    Same steps on every theme, so dark and light themes get the same relationships.
    var turfH = hueOf(turfSrc, fgH), turfC = chromaOf(turfSrc, 0.85, 0.05, 0.14)
    var P = {}
    P.dark = dark
    P.sources = { turf: turfSrc && turfSrc.role, water: waterSrc && waterSrc.role, sand: sandSrc && sandSrc.role, flag: flagSrc && flagSrc.role }
    P.void = bg
    // putting surface is the most prominent ground, fairway mid, rough recedes (same order as a real course)
    P.turf = lch(at(0.31), turfC, turfH)
    P.turfAlt = lch(at(0.335), turfC, turfH)
    P.fairway = lch(at(0.215), turfC * 0.95, turfH)
    P.fairwayAlt = lch(at(0.24), turfC * 0.95, turfH)
    P.rough = lch(at(0.125), turfC * 0.7, turfH)
    P.sand = sandSrc ? lch(at(0.46), chromaOf(sandSrc, 0.6, 0.045, 0.1), sandSrc.H) : lch(at(0.46), 0.012, fgH)
    P.water = waterSrc ? lch(at(0.19), chromaOf(waterSrc, 0.85, 0.05, 0.14), waterSrc.H) : lch(at(0.075), 0.0, fgH)
    P.waterHi = lch(at(waterSrc ? 0.30 : 0.2), waterSrc ? chromaOf(waterSrc, 0.7, 0.04, 0.12) : 0, hueOf(waterSrc, fgH))
    P.wall = ensure(mix(bg, fg, 0.62), [bg], 3.0).c
    P.wallSide = mix(P.wall, bg, 0.45)
    // distinct surfaces: every pair must be visibly different even before patterns are drawn
    var MIN_D = 0.05
    P.fairway = apart(P.fairway, P.turf, MIN_D, -s)
    P.rough = apart(P.rough, P.fairway, MIN_D, -s)
    P.sand = apart(P.sand, P.turf, MIN_D, s)
    P.water = apart(P.water, P.turf, MIN_D, -s)
    P.water = apart(P.water, P.rough, 0.035, -s)

    // 3. Things that must be seen: contrast guards (graphics 3:1, text 4.5:1; WCAG 2.2 SC 1.4.11 / 1.4.3).
    var ground = [P.turf, P.turfAlt, P.fairway, P.fairwayAlt, P.rough] // surfaces you putt across; sand relies on the ring
    var ballE = ensure(dark ? "#ffffff" : "#000000", ground, 3.0)
    if (ratio(fg, P.turf) >= 3 && minRatio(fg, ground) >= 3) ballE = { c: fg } // prefer the theme's own foreground when it already holds
    P.ball = ballE.c
    P.ballRing = ensure(relLum(P.ball) > 0.4 ? "#000000" : "#ffffff", [P.ball], 4.5).c // visible on sand too
    P.cup = ensure(dark ? lch(Math.max(0.05, toLch(bg).L - 0.12), 0, 0) : mix(fg, bg, 0.1), [P.turf, P.turfAlt, P.fairway], 3.0).c
    P.cupRim = mix(P.turf, fg, 0.35)
    var flagBase = flagSrc ? lch(0.68, clamp(flagSrc.C, 0.1, 0.2), flagSrc.H) : (r.accent)
    var flagE = ensure(flagBase, [P.turf, P.turfAlt, P.rough, bg], 3.0)
    P.flag = flagE.c
    P.pole = mix(P.turf, fg, 0.8)
    var aimBase = chromatic(r.accent) ? r.accent : fg
    // Greens and the page can share one ink. Sand, water, and walls sit on
    // both sides of that lightness, so the painter draws aimHalo behind the
    // dots and one of the two reads on every ground.
    var aimE = ensure(aimBase, [P.turf, P.turfAlt, P.fairway, P.fairwayAlt, P.rough, bg], 3.0)
    P.aim = aimE.c
    P.aimHalo = ensure(relLum(P.aim) > 0.4 ? "#000000" : "#ffffff", [P.aim], 3.0).c
    P.meterOff = mix(bg, fg, 0.14)
    P.meterOn = P.aim
    P.meterHot = P.flag
    P.meterEdge = mix(bg, fg, 0.3)
    P.wind = ensure(waterSrc ? waterSrc.hex : (chromatic(r.accent) ? r.accent : fg), [bg], 3.0).c
    P.text = ensure(fg, [bg], 4.5).c
    P.textDim = ensure(mix(bg, fg, 0.62), [bg], 4.5).c
    P.panel = mix(bg, fg, 0.06)
    P.panelEdge = mix(bg, fg, 0.18)
    // Accent hue, held so the title mark stays visible on the page and the panel.
    P.accent = ensure(chromatic(r.accent) ? r.accent : fg, [bg, P.panel], 3.0).c
    P.button = ensure(chromatic(r.accent) ? r.accent : fg, [bg], 3.0).c
    P.buttonText = ratio(bg, P.button) >= ratio(fg, P.button) ? bg : fg
    P.shadow = mix(bg, "#000000", dark ? 0.55 : 0.2)
    // Focus ring sits on the panel, outside the control, so it has to clear the panel and the page.
    P.focus = ensure(chromatic(r.accent) ? r.accent : fg, [P.panel, bg], 3.0).c
    P.particle = P.flag
    P.splash = P.waterHi
    P.spark = P.aim

    // 4. Report: every guard, so tests (and the contact sheet) can show them.
    function row(name, a, bs, min) { return { name: name, ratio: minRatio(a, bs), min: min, ok: minRatio(a, bs) >= min } }
    P.report = [
      row("ball / ground", P.ball, ground, 3),
      row("ring / ball", P.ballRing, [P.ball], 4.5),
      row("aim / ground", P.aim, [P.turf, P.turfAlt, P.fairway, P.fairwayAlt, P.rough], 3),
      row("aim halo / aim", P.aimHalo, [P.aim], 3),
      row("flag / turf", P.flag, [P.turf, P.turfAlt, P.rough], 3),
      row("cup / turf", P.cup, [P.turf, P.fairway], 3),
      row("wall / bg", P.wall, [bg], 3),
      row("text / bg", P.text, [bg], 4.5),
      row("text dim / bg", P.textDim, [bg], 4.5),
      row("focus / panel", P.focus, [P.panel, bg], 3)
    ]
    P.minGraphic = Math.min.apply(null, P.report.map(function (x) { return x.ratio }))
    return P
  }

  // Height tint for one tile: h in [-1, 1]; positive = lighter, negative = darker (Lightness only).
  function shade(hex, h) { var k = toLch(hex); return lch(k.L + 0.045 * h, k.C, k.H) }

  return { derive: derive, mix: mix, ratio: ratio, shade: shade, lch: lch, toLch: toLch, dist: dist, ensure: ensure }
})()
if (typeof module !== "undefined") module.exports = OmaPalette
