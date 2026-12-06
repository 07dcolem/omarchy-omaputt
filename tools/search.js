// Deterministic shot search over Engine.simulate. No QML imports.
// Loaded by tests and by tools/difficulty-report.mjs.
function makeSearch(E) {
  function cupDist(hole, x, y) {
    return Math.hypot(hole.cup.x - x, hole.cup.y - y)
  }

  function nearestPath(path, x, y) {
    var best = 0
    var bestD = 1e9
    for (var i = 0; i < path.length; i++) {
      var d = Math.hypot(path[i].x - x, path[i].y - y)
      if (d < bestD) { bestD = d; best = i }
    }
    return { index: best, dist: bestD }
  }

  function aimsFrom(hole, x, y, path) {
    var here = nearestPath(path, x, y)
    var aims = []
    var steps = [2, 3]
    for (var s = 0; s < steps.length; s++) {
      var i = Math.min(path.length - 1, here.index + steps[s])
      if (i > here.index) aims.push(path[i])
    }
    if (cupDist(hole, x, y) < 8) aims.push({ x: hole.cup.x, y: hole.cup.y })
    if (!aims.length) aims.push({ x: hole.cup.x, y: hole.cup.y })
    return aims
  }

  function consider(hole, x, y, wind, base, off, power, path, weather) {
    var shot = E.simulate(hole, x, y, base + off, power, wind, weather, 0)
    var r = shot.result || {}
    var bx = shot.ball.x
    var by = shot.ball.y
    var sunk = !!r.sunk
    var hazard = r.hazard || null
    var along = nearestPath(path, bx, by)
    var cost
    if (sunk) cost = -10000
    else if (hazard) cost = 9000 + cupDist(hole, bx, by)
    else {
      var surf = E.surfaceAt(hole, bx, by)
      var pen = surf === "sand" ? 8 : (surf === "rough" ? 2 : (surf === "wall" || surf === "void" ? 8 : 0))
      if (surf !== "wall" && surf !== "void" && besideWall(hole, bx, by)) pen += 9
      var left = path.length - along.index
      cost = left * 3 + along.dist + pen
      if (along.dist > 1.6) cost += 4
    }
    return { cost: cost, x: bx, y: by, sunk: sunk, hazard: hazard, power: power, angle: base + off }
  }

  function besideWall(hole, x, y) {
    var c = Math.floor(x)
    var r = Math.floor(y)
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    for (var i = 0; i < 4; i++) {
      var cc = c + dirs[i][0]
      var rr = r + dirs[i][1]
      if (cc < 0 || rr < 0 || cc >= hole.cols || rr >= hole.rows) return true
      if (hole.surfaces[rr * hole.cols + cc] === "wall") return true
    }
    return false
  }

  function bestShot(hole, x, y, wind, path, weather) {
    var cupD = cupDist(hole, x, y)
    var aims = aimsFrom(hole, x, y, path)
    var powers = cupD < 2.4
      ? [0.1, 0.16, 0.24, 0.34, 0.48]
      : [0.22, 0.34, 0.46, 0.58, 0.72, 0.88]
    var best = null
    for (var a = 0; a < aims.length; a++) {
      var aim = aims[a]
      var base = Math.atan2(aim.y - y, aim.x - x)
      for (var deg = -18; deg <= 18; deg += 6) {
        var off = deg * Math.PI / 180
        for (var p = 0; p < powers.length; p++) {
          var cand = consider(hole, x, y, wind, base, off, powers[p], path, weather)
          if (!best || cand.cost < best.cost) best = cand
        }
      }
    }
    return best
  }

  // Greedy multi-shot. Returns the stroke count, or null if it does not sink.
  function solveHole(hole, wind, maxStrokes, log, weather) {
    var path = E.fairCorridor ? E.fairCorridor(hole) : E.corridor(hole)
    var x = hole.tee.x
    var y = hole.tee.y
    var strokes = 0
    var seen = {}
    var calm = wind || { angle: 0, mph: 0 }
    while (strokes < maxStrokes) {
      var key = Math.round(x * 5) + ":" + Math.round(y * 5)
      if (seen[key]) {
        if (log) log({ stop: "seen", x: x, y: y, strokes: strokes })
        return null
      }
      seen[key] = 1
      var pick = bestShot(hole, x, y, calm, path, weather)
      if (!pick) return null
      strokes++
      if (log) log({
        n: strokes, fromX: x, fromY: y, x: pick.x, y: pick.y,
        sunk: pick.sunk, hazard: pick.hazard, cost: pick.cost,
        power: pick.power, angle: pick.angle
      })
      if (pick.sunk) return strokes
      if (pick.hazard) return null
      if (Math.hypot(pick.x - x, pick.y - y) < 0.08) return null
      x = pick.x
      y = pick.y
    }
    return null
  }

  // Sensible tee shots: aim within ±35° of the cup or of the next corridor
  // waypoint, power across the useful range. rng is mulberry32-style [0,1).
  function sampleTee(hole, wind, count, rng, weather) {
    var path = E.fairCorridor ? E.fairCorridor(hole) : E.corridor(hole)
    var next = null
    for (var i = 0; i < path.length; i++) {
      var d = Math.hypot(path[i].x - hole.tee.x, path[i].y - hole.tee.y)
      if (d > 1.5) { next = path[i]; break }
    }
    if (!next) next = { x: hole.cup.x, y: hole.cup.y }
    var toCup = Math.atan2(hole.cup.y - hole.tee.y, hole.cup.x - hole.tee.x)
    var toNext = Math.atan2(next.y - hole.tee.y, next.x - hole.tee.x)
    var calm = wind || { angle: 0, mph: 0 }
    var holed = 0
    var green = 0
    var hazard = 0
    var span = 35 * Math.PI / 180
    for (var n = 0; n < count; n++) {
      var base = rng() < 0.5 ? toCup : toNext
      var ang = base + (rng() * 2 - 1) * span
      var power = 0.22 + rng() * 0.78
      var shot = E.simulate(hole, hole.tee.x, hole.tee.y, ang, power, calm, weather, 0)
      var r = shot.result || {}
      if (r.sunk) { holed++; green++; continue }
      if (r.hazard) { hazard++; continue }
      var surf = E.surfaceAt(hole, shot.ball.x, shot.ball.y)
      var near = Math.hypot(hole.cup.x - shot.ball.x, hole.cup.y - shot.ball.y) <= 2
      if (surf === "green" || near) green++
    }
    return {
      shots: count,
      holeOut: holed / count,
      green: green / count,
      hazard: hazard / count
    }
  }

  return { solveHole: solveHole, sampleTee: sampleTee }
}

if (typeof module !== "undefined") module.exports = { makeSearch: makeSearch }
