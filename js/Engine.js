// Fixed-step mini-golf physics. No QML imports. ES5 so the same file loads
// under QML ".pragma library" and under node (tests strip the pragma line).
.pragma library
var OmaEngine = (function () {
  var BALL_R = 0.17
  var FRIC = { green: 1.62, fairway: 1.22, rough: 3.35, sand: 7.1, water: 1.62, wall: 1.62, void: 1.62 }
  var SLOPE = 3.05
  var WIND_K = 0.052
  var REST = 0.46
  var LINEAR = 0.2
  var CUP_R = 0.2
  var MAX_SPEED = 13
  var PREVIEW_STEPS = 52
  var STEP = 1 / 90
  var MAX_SHOT_STEPS = 1080
  // Weather is a hole roll, not a change to the clear step. Rain and storm
  // scale every surface friction by RAIN_FRIC. 1.04 shortens a roll and still
  // lets the built-in solver finish every hole. Storm gusts within ±10% of
  // the seeded mph. Gusty raises that base with GUSTY_SCALE and GUSTY_ADD,
  // still capped by MPH_CAP, then uses the same gust. Fog and penguins do
  // not enter the weather step.
  var RAIN_FRIC = 1.04
  var GUST_FRAC = 0.10
  var GUST_RATE = 1.7
  var MPH_CAP = 14
  var GUSTY_SCALE = 1.05
  var GUSTY_ADD = 0.5
  var BAD_RATE = 1 / 14
  var PENGUIN_RATE = 1 / 50
  var BAD_KINDS = ["rain", "storm", "gusty", "fog"]

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v) }

  function launchSpeed(power) {
    var p = clamp(power, 0, 1)
    return p * 7.15
  }

  function rollWind(rng) {
    var bag = [0, 2, 3, 4, 4, 5, 6, 7, 8, 9, 11, 12]
    var roll = rng ? rng : Math.random
    var mph = bag[Math.floor(roll() * bag.length)]
    if (mph === undefined) mph = 4
    return { angle: roll() * Math.PI * 2, mph: mph }
  }

  function surfaceAt(hole, x, y) {
    var c = Math.floor(x)
    var r = Math.floor(y)
    if (c < 0 || r < 0 || c >= hole.cols || r >= hole.rows) return "void"
    return hole.surfaces[r * hole.cols + c] || "void"
  }

  function sampleHeight(hole, x, y) {
    var cols = hole.cols
    var rows = hole.rows
    var fx = clamp(x - 0.5, 0, Math.max(0, cols - 1))
    var fy = clamp(y - 0.5, 0, Math.max(0, rows - 1))
    var x0 = Math.floor(fx)
    var y0 = Math.floor(fy)
    var x1 = Math.min(x0 + 1, cols - 1)
    var y1 = Math.min(y0 + 1, rows - 1)
    var tx = fx - x0
    var ty = fy - y0
    var H = hole.heights
    var h00 = H[y0 * cols + x0] || 0
    var h10 = H[y0 * cols + x1] || 0
    var h01 = H[y1 * cols + x0] || 0
    var h11 = H[y1 * cols + x1] || 0
    return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty
  }

  function sampleGradient(hole, x, y) {
    var e = 0.22
    return {
      dhdx: (sampleHeight(hole, x + e, y) - sampleHeight(hole, x - e, y)) / (2 * e),
      dhdy: (sampleHeight(hole, x, y + e) - sampleHeight(hole, x, y - e)) / (2 * e)
    }
  }

  function resolveCircleRect(ball, l, t, ri, b) {
    var nearestX = clamp(ball.x, l, ri)
    var nearestY = clamp(ball.y, t, b)
    var dx = ball.x - nearestX
    var dy = ball.y - nearestY
    var d2 = dx * dx + dy * dy
    var rad = BALL_R
    if (d2 >= rad * rad) return 0
    if (d2 < 1e-10) {
      var left = ball.x - l
      var right = ri - ball.x
      var top = ball.y - t
      var bot = b - ball.y
      var m = Math.min(left, right, top, bot)
      if (m === left) { ball.x = l - rad; dx = -1; dy = 0 }
      else if (m === right) { ball.x = ri + rad; dx = 1; dy = 0 }
      else if (m === top) { ball.y = t - rad; dx = 0; dy = -1 }
      else { ball.y = b + rad; dx = 0; dy = 1 }
    } else {
      var d = Math.sqrt(d2)
      var pen = rad - d
      dx /= d
      dy /= d
      ball.x += dx * pen
      ball.y += dy * pen
    }
    var vn = ball.vx * dx + ball.vy * dy
    if (vn < -0.12) {
      var rest = Math.abs(vn) > 1 ? REST : 0.18
      ball.vx -= (1 + rest) * vn * dx
      ball.vy -= (1 + rest) * vn * dy
      var tx = -dy
      var ty = dx
      var vt = ball.vx * tx + ball.vy * ty
      ball.vx -= vt * 0.18 * tx
      ball.vy -= vt * 0.18 * ty
      return -vn
    }
    if (vn < 0) {
      ball.vx -= vn * dx
      ball.vy -= vn * dy
    }
    return 0
  }

  function resolveWalls(hole, ball) {
    var impact = 0
    var r = BALL_R
    for (var iter = 0; iter < 3; iter++) {
      var c0 = Math.floor(ball.x - r)
      var c1 = Math.floor(ball.x + r)
      var r0 = Math.floor(ball.y - r)
      var r1 = Math.floor(ball.y + r)
      for (var rr = r0; rr <= r1; rr++) {
        for (var cc = c0; cc <= c1; cc++) {
          if (cc < 0 || rr < 0 || cc >= hole.cols || rr >= hole.rows) continue
          if (hole.surfaces[rr * hole.cols + cc] !== "wall") continue
          var hit = resolveCircleRect(ball, cc, rr, cc + 1, rr + 1)
          if (hit > impact) impact = hit
        }
      }
    }
    return impact
  }

  function affectsPhysics(weather) {
    var t = weather && weather.type
    return t === "rain" || t === "storm" || t === "gusty"
  }

  function gustBase(mph, type) {
    var base = mph > 0 ? mph : 0
    if (type === "gusty") {
      base = base * GUSTY_SCALE + GUSTY_ADD
      if (base > MPH_CAP) base = MPH_CAP
    }
    return base
  }

  // mph(t) = clamp(base * (1 + GUST_FRAC * sin(t * GUST_RATE + phase)), 0, MPH_CAP).
  // phase comes from the hole weather seed. t is sim time, never wall time.
  function liveWind(wind, weather, time) {
    var angle = wind && wind.angle ? wind.angle : 0
    var mph = wind && wind.mph ? wind.mph : 0
    var type = weather && weather.type
    if (type !== "storm" && type !== "gusty") return { angle: angle, mph: mph }
    var base = gustBase(mph, type)
    var phase = weather && typeof weather.phase === "number" ? weather.phase : 0
    var t = typeof time === "number" && isFinite(time) ? time : 0
    var next = base * (1 + GUST_FRAC * Math.sin(t * GUST_RATE + phase))
    if (next < 0) next = 0
    if (next > MPH_CAP) next = MPH_CAP
    return { angle: angle, mph: next }
  }

  function holeWeatherSeed(courseId, holeIndex, roundSeed) {
    return hashSeed("wx|" + String(courseId) + "#" + holeIndex + "#" + (roundSeed >>> 0))
  }

  function holePenguinSeed(courseId, holeIndex, roundSeed) {
    return hashSeed("pg|" + String(courseId) + "#" + holeIndex + "#" + (roundSeed >>> 0))
  }

  function gustPhase(seed) {
    return mulberry32((seed + 0x9e3779b9) >>> 0)() * Math.PI * 2
  }

  // First draw is the 1/14 bad-weather roll. The second picks the kind.
  // Penguins are a separate seed. They replace the kind when both hit.
  function rollHoleWeather(courseId, holeIndex, roundSeed) {
    var seed = holeWeatherSeed(courseId, holeIndex, roundSeed)
    var rng = mulberry32(seed)
    var bad = rng() < BAD_RATE
    var kind = "clear"
    if (bad) {
      var idx = Math.floor(rng() * BAD_KINDS.length)
      if (idx < 0 || idx >= BAD_KINDS.length) idx = 0
      kind = BAD_KINDS[idx]
    }
    var penguins = mulberry32(holePenguinSeed(courseId, holeIndex, roundSeed))() < PENGUIN_RATE
    return {
      type: penguins ? "penguins" : kind,
      kind: kind,
      bad: bad,
      penguins: penguins,
      seed: seed,
      phase: gustPhase(seed)
    }
  }

  function resolveCup(hole, ball, x0, y0) {
    var cx = hole.cup.x
    var cy = hole.cup.y
    var sx = ball.x - x0
    var sy = ball.y - y0
    var len2 = sx * sx + sy * sy
    var t = 1
    if (len2 > 1e-10) t = clamp(((cx - x0) * sx + (cy - y0) * sy) / len2, 0, 1)
    var px = x0 + sx * t
    var py = y0 + sy * t
    var dist = Math.hypot(px - cx, py - cy)
    if (dist > CUP_R) return null
    var speed = Math.hypot(ball.vx, ball.vy)
    var edge = dist / CUP_R
    var allow = 2.05 * (1 - edge) + 0.78 * edge
    if (speed <= allow) return "sink"
    return "lip"
  }

  function stepBall(hole, ball, wind, dt, weather, simTime) {
    if (affectsPhysics(weather)) return stepBallWeather(hole, ball, wind, dt, weather, simTime)
    var before = surfaceAt(hole, ball.x, ball.y)
    var g = sampleGradient(hole, ball.x, ball.y)
    var ax = -SLOPE * g.dhdx + Math.cos(wind.angle) * wind.mph * WIND_K
    var ay = -SLOPE * g.dhdy + Math.sin(wind.angle) * wind.mph * WIND_K
    var fr = FRIC[before] || 1.62
    var speed0 = Math.hypot(ball.vx, ball.vy)
    if (speed0 < 0.075) {
      var a = Math.hypot(ax, ay)
      if (a <= fr) {
        ball.vx = 0
        ball.vy = 0
        return { rest: true, sunk: false, hazard: null, impact: 0, lip: false, sandEnter: false, surface: before }
      }
      ax -= (fr * ax) / a
      ay -= (fr * ay) / a
    } else {
      ax -= (fr * ball.vx) / speed0
      ay -= (fr * ball.vy) / speed0
    }
    ax -= LINEAR * ball.vx
    ay -= LINEAR * ball.vy
    ball.vx += ax * dt
    ball.vy += ay * dt
    var sp = Math.hypot(ball.vx, ball.vy)
    if (sp > MAX_SPEED) {
      ball.vx = (ball.vx / sp) * MAX_SPEED
      ball.vy = (ball.vy / sp) * MAX_SPEED
      sp = MAX_SPEED
    }
    var x0 = ball.x
    var y0 = ball.y
    ball.x += ball.vx * dt
    ball.y += ball.vy * dt
    ball.spin += sp * dt * 6
    var impact = resolveWalls(hole, ball)
    var cup = resolveCup(hole, ball, x0, y0)
    if (cup === "sink") {
      ball.x = hole.cup.x
      ball.y = hole.cup.y
      ball.vx = 0
      ball.vy = 0
      return { rest: false, sunk: true, hazard: null, impact: impact, lip: false, sandEnter: false, surface: before }
    }
    var after = surfaceAt(hole, ball.x, ball.y)
    if (after === "water") {
      ball.vx = 0
      ball.vy = 0
      return { rest: false, sunk: false, hazard: "water", impact: impact, lip: cup === "lip", sandEnter: false, surface: after }
    }
    if (after === "void") {
      ball.vx = 0
      ball.vy = 0
      return { rest: false, sunk: false, hazard: "oob", impact: impact, lip: cup === "lip", sandEnter: false, surface: after }
    }
    var speed = Math.hypot(ball.vx, ball.vy)
    var g2 = sampleGradient(hole, ball.x, ball.y)
    var holdAx = -SLOPE * g2.dhdx + Math.cos(wind.angle) * wind.mph * WIND_K
    var holdAy = -SLOPE * g2.dhdy + Math.sin(wind.angle) * wind.mph * WIND_K
    var fr2 = FRIC[after] || fr
    if (speed < 0.07 && Math.hypot(holdAx, holdAy) <= fr2) {
      ball.vx = 0
      ball.vy = 0
      return {
        rest: true, sunk: false, hazard: null, impact: impact, lip: cup === "lip",
        sandEnter: before !== "sand" && after === "sand", surface: after
      }
    }
    return {
      rest: false, sunk: false, hazard: null, impact: impact, lip: cup === "lip",
      sandEnter: before !== "sand" && after === "sand", surface: after
    }
  }

  // Same integrator as the clear step. Friction and wind differ. REST, SLOPE,
  // and launch speed do not.
  function stepBallWeather(hole, ball, wind, dt, weather, simTime) {
    var before = surfaceAt(hole, ball.x, ball.y)
    var g = sampleGradient(hole, ball.x, ball.y)
    var live = liveWind(wind, weather, simTime || 0)
    var ax = -SLOPE * g.dhdx + Math.cos(live.angle) * live.mph * WIND_K
    var ay = -SLOPE * g.dhdy + Math.sin(live.angle) * live.mph * WIND_K
    var mul = (weather.type === "rain" || weather.type === "storm") ? RAIN_FRIC : 1
    var fr = (FRIC[before] || 1.62) * mul
    var speed0 = Math.hypot(ball.vx, ball.vy)
    if (speed0 < 0.075) {
      var a = Math.hypot(ax, ay)
      if (a <= fr) {
        ball.vx = 0
        ball.vy = 0
        return { rest: true, sunk: false, hazard: null, impact: 0, lip: false, sandEnter: false, surface: before }
      }
      ax -= (fr * ax) / a
      ay -= (fr * ay) / a
    } else {
      ax -= (fr * ball.vx) / speed0
      ay -= (fr * ball.vy) / speed0
    }
    ax -= LINEAR * ball.vx
    ay -= LINEAR * ball.vy
    ball.vx += ax * dt
    ball.vy += ay * dt
    var sp = Math.hypot(ball.vx, ball.vy)
    if (sp > MAX_SPEED) {
      ball.vx = (ball.vx / sp) * MAX_SPEED
      ball.vy = (ball.vy / sp) * MAX_SPEED
      sp = MAX_SPEED
    }
    var x0 = ball.x
    var y0 = ball.y
    ball.x += ball.vx * dt
    ball.y += ball.vy * dt
    ball.spin += sp * dt * 6
    var impact = resolveWalls(hole, ball)
    var cup = resolveCup(hole, ball, x0, y0)
    if (cup === "sink") {
      ball.x = hole.cup.x
      ball.y = hole.cup.y
      ball.vx = 0
      ball.vy = 0
      return { rest: false, sunk: true, hazard: null, impact: impact, lip: false, sandEnter: false, surface: before }
    }
    var after = surfaceAt(hole, ball.x, ball.y)
    if (after === "water") {
      ball.vx = 0
      ball.vy = 0
      return { rest: false, sunk: false, hazard: "water", impact: impact, lip: cup === "lip", sandEnter: false, surface: after }
    }
    if (after === "void") {
      ball.vx = 0
      ball.vy = 0
      return { rest: false, sunk: false, hazard: "oob", impact: impact, lip: cup === "lip", sandEnter: false, surface: after }
    }
    var speed = Math.hypot(ball.vx, ball.vy)
    var g2 = sampleGradient(hole, ball.x, ball.y)
    var holdAx = -SLOPE * g2.dhdx + Math.cos(live.angle) * live.mph * WIND_K
    var holdAy = -SLOPE * g2.dhdy + Math.sin(live.angle) * live.mph * WIND_K
    var fr2 = (FRIC[after] || (FRIC[before] || 1.62)) * mul
    if (speed < 0.07 && Math.hypot(holdAx, holdAy) <= fr2) {
      ball.vx = 0
      ball.vy = 0
      return {
        rest: true, sunk: false, hazard: null, impact: impact, lip: cup === "lip",
        sandEnter: before !== "sand" && after === "sand", surface: after
      }
    }
    return {
      rest: false, sunk: false, hazard: null, impact: impact, lip: cup === "lip",
      sandEnter: before !== "sand" && after === "sand", surface: after
    }
  }

  function predict(hole, ball, angle, power, wind, weather, startTime) {
    var speed = launchSpeed(power)
    var b = {
      x: ball.x, y: ball.y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, spin: 0
    }
    var pts = [{ x: b.x, y: b.y }]
    var end = "roll"
    var t = typeof startTime === "number" ? startTime : 0
    var use = affectsPhysics(weather)
    for (var i = 0; i < PREVIEW_STEPS; i++) {
      var r = use ? stepBall(hole, b, wind, STEP, weather, t) : stepBall(hole, b, wind, STEP)
      if (use) t += STEP
      if (r.sunk) { end = "sink"; break }
      if (i % 3 === 0) pts.push({ x: b.x, y: b.y })
      if (r.hazard) { end = "hazard"; break }
      if (r.rest) { end = "rest"; break }
    }
    return { pts: pts, end: end }
  }

  function nearestOpen(hole, x, y) {
    function ok(sx, sy) {
      var s = surfaceAt(hole, sx, sy)
      return s === "green" || s === "fairway" || s === "rough" || s === "sand"
    }
    if (ok(x, y)) return { x: x, y: y }
    for (var rad = 1; rad < 12; rad++) {
      for (var rr = -rad; rr <= rad; rr++) {
        for (var cc = -rad; cc <= rad; cc++) {
          var px = Math.floor(x) + cc + 0.5
          var py = Math.floor(y) + rr + 0.5
          if (ok(px, py)) return { x: px, y: py }
        }
      }
    }
    return { x: clamp(x, 1, hole.cols - 1), y: clamp(y, 1, hole.rows - 1) }
  }

  // Run one shot at a fixed step until it ends. `frameDt` only batches steps.
  function playShot(hole, x, y, angle, power, wind, frameDt, weather, startTime) {
    var speed = launchSpeed(power)
    var ball = {
      x: x, y: y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, spin: 0
    }
    var acc = 0
    var pts = []
    var frames = 0
    var ended = null
    var dt = frameDt > 0 ? frameDt : STEP
    var t = typeof startTime === "number" ? startTime : 0
    var use = affectsPhysics(weather)
    while (frames++ < 8000 && !ended) {
      acc += dt
      var guard = 0
      while (acc >= STEP - 1e-12 && guard++ < 64) {
        acc -= STEP
        var r = use ? stepBall(hole, ball, wind, STEP, weather, t) : stepBall(hole, ball, wind, STEP)
        if (use) t += STEP
        pts.push(ball.x, ball.y)
        if (r.sunk || r.hazard || r.rest) { ended = r; break }
        if (pts.length >= MAX_SHOT_STEPS) { ended = r; break }
      }
    }
    return { ball: ball, pts: pts, result: ended }
  }

  // Same integration as playShot, without storing the trajectory.
  function simulate(hole, x, y, angle, power, wind, weather, startTime) {
    var speed = launchSpeed(power)
    var ball = {
      x: x, y: y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, spin: 0
    }
    var ended = null
    var steps = 0
    var t = typeof startTime === "number" ? startTime : 0
    var use = affectsPhysics(weather)
    while (steps < MAX_SHOT_STEPS && !ended) {
      steps++
      var r = use ? stepBall(hole, ball, wind, STEP, weather, t) : stepBall(hole, ball, wind, STEP)
      if (use) t += STEP
      if (r.sunk || r.hazard || r.rest) ended = r
    }
    return { ball: ball, result: ended, steps: steps }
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

  // One wind for a hole in a round. Dunes (windForward) push along the
  // tee-to-cup chord at a higher speed, so the wind moves the ball more
  // than a draw from the calm-possible bag.
  function seededWind(hole, windForward, seed) {
    var rng = mulberry32(seed)
    var wind = rollWind(rng)
    if (windForward && hole && hole.tee && hole.cup) {
      var ang = Math.atan2(hole.cup.y - hole.tee.y, hole.cup.x - hole.tee.x)
      var bag = [7, 8, 9, 11, 12, 8, 9, 11, 12, 9]
      var mph = bag[Math.floor(rng() * bag.length)]
      if (mph === undefined) mph = 9
      wind = { angle: ang + (rng() - 0.5) * (Math.PI / 9), mph: mph }
    }
    return wind
  }

  function holeWindSeed(courseId, holeIndex, roundSeed) {
    return hashSeed(String(courseId) + "#" + holeIndex + "#" + (roundSeed >>> 0))
  }

  function fnv(pts) {
    var h = 2166136261
    for (var i = 0; i < pts.length; i++) {
      var s = pts[i].toFixed(8)
      for (var k = 0; k < s.length; k++) {
        h ^= s.charCodeAt(k)
        h = Math.imul(h, 16777619)
      }
    }
    return (h >>> 0).toString(16)
  }

  function playable(s) {
    return s === "green" || s === "fairway" || s === "rough" || s === "sand"
  }

  function reachable(hole) {
    var cols = hole.cols
    var start = Math.floor(hole.tee.y) * cols + Math.floor(hole.tee.x)
    var goal = Math.floor(hole.cup.y) * cols + Math.floor(hole.cup.x)
    if (!playable(hole.surfaces[start]) || !playable(hole.surfaces[goal])) return false
    var seen = new Array(cols * hole.rows)
    var q = [start]
    seen[start] = 1
    var qh = 0
    var dirs = [-1, 1, -cols, cols]
    while (qh < q.length) {
      var i = q[qh++]
      if (i === goal) return true
      for (var d = 0; d < 4; d++) {
        var n = i + dirs[d]
        if (d < 2) {
          var row = Math.floor(i / cols)
          if (Math.floor(n / cols) !== row) continue
        }
        if (n < 0 || n >= seen.length || seen[n]) continue
        if (!playable(hole.surfaces[n])) continue
        seen[n] = 1
        q.push(n)
      }
    }
    return false
  }

  // Parent-walk from the cup back along a BFS tree so shots can aim down the corridor.
  function corridor(hole) {
    var cols = hole.cols
    var ncells = cols * hole.rows
    var start = Math.floor(hole.tee.y) * cols + Math.floor(hole.tee.x)
    var goal = Math.floor(hole.cup.y) * cols + Math.floor(hole.cup.x)
    var prev = new Array(ncells)
    prev[start] = -1
    var q = [start]
    var qh = 0
    var found = false
    while (qh < q.length) {
      var i = q[qh++]
      if (i === goal) { found = true; break }
      var col = i % cols
      var neigh = []
      if (col > 0) neigh.push(i - 1)
      if (col + 1 < cols) neigh.push(i + 1)
      if (i - cols >= 0) neigh.push(i - cols)
      if (i + cols < ncells) neigh.push(i + cols)
      for (var k = 0; k < neigh.length; k++) {
        var n = neigh[k]
        if (prev[n] !== undefined) continue
        if (!playable(hole.surfaces[n])) continue
        prev[n] = i
        q.push(n)
      }
    }
    var pts = []
    if (!found) return [{ x: hole.cup.x, y: hole.cup.y }]
    var cur = goal
    var guard = 0
    while (cur !== start && cur >= 0 && guard++ < ncells) {
      pts.push({ x: (cur % cols) + 0.5, y: Math.floor(cur / cols) + 0.5 })
      cur = prev[cur]
    }
    pts.reverse()
    if (!pts.length) pts.push({ x: hole.cup.x, y: hole.cup.y })
    return pts
  }

  // Playing line: fairway and green are cheap, rough is slower, sand is a last resort.
  // The unweighted corridor() can cut a dogleg through sand; this one stays on the ribbon.
  function fairCorridor(hole) {
    var cols = hole.cols
    var ncells = cols * hole.rows
    var start = Math.floor(hole.tee.y) * cols + Math.floor(hole.tee.x)
    var goal = Math.floor(hole.cup.y) * cols + Math.floor(hole.cup.x)
    function beside(idx) {
      var col = idx % cols
      var row = Math.floor(idx / cols)
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      for (var d = 0; d < 4; d++) {
        var cc = col + dirs[d][0]
        var rr = row + dirs[d][1]
        if (cc < 0 || rr < 0 || cc >= cols || rr >= hole.rows) return true
        if (hole.surfaces[rr * cols + cc] === "wall") return true
      }
      return false
    }
    function enter(surf, idx) {
      var base = 0
      if (surf === "green" || surf === "fairway") base = 1
      else if (surf === "rough") base = 6
      else if (surf === "sand") base = 16
      else return 0
      if (beside(idx)) base += 3
      return base
    }
    var dist = new Array(ncells)
    var prev = new Array(ncells)
    var i
    for (i = 0; i < ncells; i++) dist[i] = 1e9
    if (!playable(hole.surfaces[start]) || !playable(hole.surfaces[goal])) {
      return [{ x: hole.cup.x, y: hole.cup.y }]
    }
    dist[start] = 0
    prev[start] = -1
    var heap = [start]
    var seen = new Array(ncells)
    while (heap.length) {
      var best = 0
      for (i = 1; i < heap.length; i++) if (dist[heap[i]] < dist[heap[best]]) best = i
      var cur = heap[best]
      heap.splice(best, 1)
      if (seen[cur]) continue
      seen[cur] = 1
      if (cur === goal) break
      var col = cur % cols
      var neigh = []
      if (col > 0) neigh.push(cur - 1)
      if (col + 1 < cols) neigh.push(cur + 1)
      if (cur - cols >= 0) neigh.push(cur - cols)
      if (cur + cols < ncells) neigh.push(cur + cols)
      for (var k = 0; k < neigh.length; k++) {
        var n = neigh[k]
        var step = enter(hole.surfaces[n], n)
        if (!step) continue
        var nd = dist[cur] + step
        if (nd < dist[n]) {
          dist[n] = nd
          prev[n] = cur
          heap.push(n)
        }
      }
    }
    if (dist[goal] >= 1e9) return [{ x: hole.cup.x, y: hole.cup.y }]
    var pts = []
    var walk = goal
    var guard = 0
    while (walk !== start && walk >= 0 && guard++ < ncells) {
      pts.push({ x: (walk % cols) + 0.5, y: Math.floor(walk / cols) + 0.5 })
      walk = prev[walk]
    }
    pts.reverse()
    if (!pts.length) pts.push({ x: hole.cup.x, y: hole.cup.y })
    return pts
  }

  return {
    BALL_R: BALL_R,
    STEP: STEP,
    MAX_SHOT_STEPS: MAX_SHOT_STEPS,
    launchSpeed: launchSpeed,
    rollWind: rollWind,
    surfaceAt: surfaceAt,
    sampleHeight: sampleHeight,
    sampleGradient: sampleGradient,
    stepBall: stepBall,
    predict: predict,
    nearestOpen: nearestOpen,
    playShot: playShot,
    simulate: simulate,
    mulberry32: mulberry32,
    seededWind: seededWind,
    holeWindSeed: holeWindSeed,
    holeWeatherSeed: holeWeatherSeed,
    holePenguinSeed: holePenguinSeed,
    rollHoleWeather: rollHoleWeather,
    liveWind: liveWind,
    gustBase: gustBase,
    affectsPhysics: affectsPhysics,
    RAIN_FRIC: RAIN_FRIC,
    GUST_FRAC: GUST_FRAC,
    GUST_RATE: GUST_RATE,
    MPH_CAP: MPH_CAP,
    GUSTY_SCALE: GUSTY_SCALE,
    GUSTY_ADD: GUSTY_ADD,
    BAD_RATE: BAD_RATE,
    PENGUIN_RATE: PENGUIN_RATE,
    fnv: fnv,
    reachable: reachable,
    corridor: corridor,
    fairCorridor: fairCorridor,
    playable: playable
  }
})()
if (typeof module !== "undefined") module.exports = OmaEngine
