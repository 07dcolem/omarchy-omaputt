// Round, rules, and editor actions. No file IO and no QML imports.
// QML and node both call OmaSession.bind(api) with the other libraries.
.pragma library
var OmaSession = (function () {
  var TOOLS = ["green", "fairway", "rough", "sand", "water", "wall", "void", "raise", "lower", "tee", "cup"]
  var STEP = 1 / 90
  var MAX_COURSES = 100

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v) }

  function bind(api) {
    var E = api.engine
    var C = api.course
    var R = api.rules
    var Courses = api.courses

    function bump(w) { w.revision++ }

    function sfx(w, name) {
      if (!w.settings.muted) w.sfx.push(name)
    }

    function burst(w, x, y, kind, n) {
      for (var i = 0; i < n && w.particles.length < 48; i++) {
        var a = (i / Math.max(1, n)) * Math.PI * 2
        var sp = 0.35 + (i % 4) * 0.18
        w.particles.push({
          x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.5, max: 0.5, kind: kind
        })
      }
    }

    function holeAt(w) {
      if (!w.course || !w.course.holes) return null
      return w.course.holes[w.holeIndex] || null
    }

    function create() {
      return {
        screen: "picker",
        overlay: "",
        course: null,
        holeIndex: 0,
        scores: [],
        best: {},
        customs: [],
        settings: { muted: true, shake: true, launcher: false, weather: true, animations: true, lastCourse: "builtin-hyprlinks" },
        sim: { ball: { x: 1, y: 1, vx: 0, vy: 0, spin: 0 }, phase: "aim", strokes: 0, hazardKind: "", trail: [] },
        wind: { angle: 0, mph: 0 },
        weather: { type: "clear", kind: "clear", bad: false, penguins: false, seed: 0, phase: 0 },
        simTime: 0,
        penguins: [],
        penguinHonkAt: -10,
        roundSeed: 1,
        aim: { active: false, angle: -Math.PI / 2, power: 0, charging: false },
        terrain: false,
        inspect: { x: 0, y: 0, zoom: 1 },
        editor: {
          tool: "green", cursorC: 1, cursorR: 1, undo: [], redo: [],
          dirty: false, stroking: false
        },
        message: "",
        messageT: 0,
        holeWord: "",
        holeShown: false,
        finished: false,
        returnToEditor: false,
        particles: [],
        trauma: 0,
        swingT: 0,
        sinkT: 0,
        hazardT: 0,
        rollSteps: 0,
        acc: 0,
        shotOrigin: { x: 1, y: 1 },
        preview: [],
        previewEnd: "",
        lastLie: "Green",
        status: "",
        importError: "",
        confirmDelete: "",
        pendingImport: null,
        allowEditor: true,
        savePending: false,
        deletedIds: [],
        sfx: [],
        surfaceRequest: "",
        launcherRequest: "",
        transition: null,
        lastEffect: "",
        intro: null,
        lastIntro: "",
        reduceMotion: false,
        practice: false,
        practiceCourse: "",
        recordsId: "",
        marks: { holes: {}, total: false },
        cheer: null,
        cheerBits: [],
        revision: 0,
        loaded: false
      }
    }

    function applySettings(w, raw) {
      if (!raw || raw.version !== 1) return
      if (typeof raw.muted === "boolean") w.settings.muted = raw.muted
      if (typeof raw.shake === "boolean") w.settings.shake = raw.shake
      if (typeof raw.launcher === "boolean") w.settings.launcher = raw.launcher
      if (typeof raw.weather === "boolean") w.settings.weather = raw.weather
      if (typeof raw.animations === "boolean") w.settings.animations = raw.animations
      if (typeof raw.lastCourse === "string" && raw.lastCourse.length <= 64 && raw.lastCourse.indexOf("/") < 0)
        w.settings.lastCourse = raw.lastCourse
    }

    function applyBest(w, raw) {
      // Version 1 is the original best map. Version 2 is the same map.
      // A version 1 file is kept in memory and marked so the next save writes 2.
      if (!raw || (raw.version !== 1 && raw.version !== 2)) return
      if (!raw.best || typeof raw.best !== "object") return
      var out = {}
      var ids = Object.keys(raw.best)
      for (var i = 0; i < ids.length && i < 200; i++) {
        var id = ids[i]
        if (!/^[a-z0-9-]{1,40}$/.test(id)) continue
        var row = raw.best[id]
        if (!row || typeof row !== "object") continue
        var holes = {}
        var total = null
        if (typeof row.total === "number" && isFinite(row.total) && row.total >= 0 && row.total < 1000)
          total = Math.round(row.total)
        if (row.holes && typeof row.holes === "object") {
          var hk = Object.keys(row.holes)
          for (var k = 0; k < hk.length && k < 18; k++) {
            var n = row.holes[hk[k]]
            if (typeof hk[k] === "string" && hk[k].length <= 40 && typeof n === "number" && isFinite(n) && n >= 0 && n < 100)
              holes[hk[k]] = Math.round(n)
          }
        }
        out[id] = { total: total, holes: holes }
      }
      w.best = out
      if (raw.version === 1) markSave(w)
    }

    function applyCustoms(w, list) {
      w.customs = []
      if (!list) return
      for (var i = 0; i < list.length && w.customs.length < MAX_COURSES; i++) {
        var c = list[i]
        if (c && c.version === 1 && c.holes && c.holes.length) w.customs.push(c)
      }
    }

    function markSave(w) { w.savePending = true }

    function motionOn(w) {
      if (!api.motion || !w) return false
      return api.motion.animationsWanted(w.settings, !!w.reduceMotion)
    }

    function inTransition(w) {
      return !!(w && w.transition)
    }

    function inIntro(w) {
      return !!(w && w.intro)
    }

    function introWanted(w) {
      if (!w || !api.intro || !api.motion) return false
      return api.motion.animationsWanted(w.settings, !!w.reduceMotion)
    }

    function beginIntro(w) {
      if (!w) return
      w.intro = null
      if (!introWanted(w) || !w.course) return
      var stats = api.intro.courseStats(w.course)
      var seed = api.intro.introSeed(w.course.id, w.roundSeed)
      var effect = api.intro.pickIntro(seed, w.lastIntro || "")
      var dur = api.intro.effectDuration(effect)
      if (!(dur >= 1500 && dur <= 2500)) return
      w.lastIntro = effect
      w.intro = {
        effect: effect,
        elapsed: 0,
        dur: dur,
        title: stats.title,
        sub: stats.sub,
        seed: seed >>> 0
      }
    }

    function skipIntro(w) {
      if (!w || !w.intro) return false
      w.intro = null
      bump(w)
      return true
    }

    function tickIntro(w, frameDt) {
      if (!w || !w.intro) return
      if (!introWanted(w) || w.screen !== "play") {
        w.intro = null
        return
      }
      var stepMs = frameDt > 0 && frameDt < 0.25 ? frameDt * 1000 : STEP * 1000
      if (!(stepMs > 0)) stepMs = STEP * 1000
      w.intro.elapsed = (w.intro.elapsed || 0) + stepMs
      var dur = w.intro.dur > 0 ? w.intro.dur : 0
      if (!(dur > 0) || w.intro.elapsed >= dur) w.intro = null
    }

    function windFor(w, hole) {
      var seed = E.holeWindSeed(w.course.id, w.holeIndex, w.roundSeed)
      return E.seededWind(hole, !!w.course.windForward, seed)
    }

    function clearWeather() {
      return { type: "clear", kind: "clear", bad: false, penguins: false, seed: 0, phase: 0 }
    }

    function weatherFor(w) {
      // Practice never rolls rain, storms, gusts, fog, or penguins.
      if (w.practice) return clearWeather()
      if (!w.settings || w.settings.weather === false || !w.course)
        return clearWeather()
      return E.rollHoleWeather(w.course.id, w.holeIndex, w.roundSeed)
    }

    function shownWind(w) {
      var type = w.weather && w.weather.type
      if (type === "storm" || type === "gusty") return E.liveWind(w.wind, w.weather, w.simTime || 0)
      return w.wind
    }

    // Visual flock only. The sim clock and the weather seed drive it.
    // Nothing here calls the ball step.
    var PENGUIN_N = 7
    var HONK_EVERY = 3.2
    var SLIDE_SLOPE = 0.09

    function takeU(w) {
      if (typeof w.penguinRngSeed !== "number")
        w.penguinRngSeed = ((w.weather && w.weather.seed) || 1) >>> 0
      var seed = w.penguinRngSeed >>> 0
      var u = E.mulberry32(seed)()
      w.penguinRngSeed = (seed + 0x6D2B79F5) >>> 0
      return u
    }

    function rollSize(w) {
      var u = takeU(w)
      if (u < 0.18) return 0.8 + takeU(w) * 0.04
      if (u < 0.32) return 1.15 + takeU(w) * 0.05
      return 0.85 + takeU(w) * 0.2
    }

    function playableName(s) {
      return s === "green" || s === "fairway" || s === "rough" || s === "sand"
    }

    function birdGap(p) {
      return 0.7 + 0.5 * ((p && p.size > 0 ? p.size : 1) * 0.48)
    }

    function distSeg(px, py, ax, ay, bx, by) {
      var vx = bx - ax
      var vy = by - ay
      var len2 = vx * vx + vy * vy
      var t = 0
      if (len2 > 1e-8) {
        t = ((px - ax) * vx + (py - ay) * vy) / len2
        if (t < 0) t = 0
        else if (t > 1) t = 1
      }
      var dx = px - (ax + vx * t)
      var dy = py - (ay + vy * t)
      return Math.sqrt(dx * dx + dy * dy)
    }

    function blocked(w, hole, p, x, y) {
      var gap = birdGap(p)
      var gap2 = gap * gap
      var ball = w.sim && w.sim.ball
      var dx
      var dy
      if (ball && typeof ball.x === "number") {
        dx = x - ball.x
        dy = y - ball.y
        if (dx * dx + dy * dy < gap2) return true
      }
      if (hole && hole.cup) {
        dx = x - hole.cup.x
        dy = y - hole.cup.y
        if (dx * dx + dy * dy < gap2) return true
      }
      if (ball && w.sim && w.sim.phase === "aim" && w.aim && !w.overlay && !w.terrain) {
        var ang = w.aim.angle || 0
        var len = 0.95
        var reach = (w.aim.power || 0) * 5.2
        if (reach > len) len = reach
        var x2 = ball.x + Math.cos(ang) * len
        var y2 = ball.y + Math.sin(ang) * len
        if (distSeg(x, y, ball.x, ball.y, x2, y2) < gap) return true
      }
      return false
    }

    function maybeHonk(w) {
      var roll = takeU(w)
      if (w.reduceMotion) return
      if (!w.settings || w.settings.muted) return
      var now = w.simTime || 0
      if (typeof w.penguinHonkAt !== "number") w.penguinHonkAt = -100
      if (now - w.penguinHonkAt < HONK_EVERY) return
      if (roll > 0.42) return
      w.penguinHonkAt = now
      sfx(w, "honk")
    }

    function makeFaller(w, hole, i) {
      var cols = hole.cols || 8
      var size = rollSize(w)
      var umbrella = takeU(w) < 0.34
      var vx = (takeU(w) - 0.5) * 0.7
      var vy = 1.45 + takeU(w) * 1.2
      var vr = (takeU(w) - 0.5) * 3.4
      if (umbrella) {
        vx *= 0.35
        vy *= 0.62
        vr *= 0.22
      }
      return {
        x: 0.8 + takeU(w) * Math.max(1, cols - 1.6),
        y: -0.75 - (i % 5) * 1.35 - takeU(w) * 1.1,
        vx: vx,
        vy: vy,
        rot: takeU(w) * Math.PI * 2,
        vr: vr,
        facing: takeU(w) < 0.5 ? -1 : 1,
        state: "fall",
        action: umbrella ? "umbrella" : "flap",
        size: size,
        squash: 1,
        flap: 0,
        waveT: 0,
        umbrella: umbrella,
        land: takeU(w) < 0.8,
        slideOk: takeU(w) < 0.7,
        lookOk: takeU(w) < 0.55,
        waveOk: takeU(w) < 0.5,
        hopOk: takeU(w) < 0.45,
        t: 0,
        still: false,
        ground: 0
      }
    }

    function safeSpots(w, hole, p) {
      var spots = []
      var r
      var c
      for (r = 1; r < hole.rows - 1; r++) {
        for (c = 1; c < hole.cols - 1; c++) {
          if (!playableName(hole.surfaces[r * hole.cols + c])) continue
          var x = c + 0.5
          var y = r + 0.5
          if (blocked(w, hole, p, x, y)) continue
          spots.push({ x: x, y: y })
        }
      }
      return spots
    }

    function steepSpot(w, hole, p) {
      var best = null
      var r
      var c
      for (r = 1; r < hole.rows - 1; r++) {
        for (c = 1; c < hole.cols - 1; c++) {
          if (!playableName(hole.surfaces[r * hole.cols + c])) continue
          var x = c + 0.5
          var y = r + 0.5
          if (blocked(w, hole, p, x, y)) continue
          var g = E.sampleGradient(hole, x, y)
          var mag = Math.sqrt(g.dhdx * g.dhdx + g.dhdy * g.dhdy)
          if (mag < SLIDE_SLOPE) continue
          if (!best || mag > best.mag) best = { x: x, y: y, g: g, mag: mag }
        }
      }
      return best
    }

    function beginWalk(p) {
      p.state = "walk"
      p.action = "walk"
      p.t = 0
      p.vr = 0
      p.vy = 0
      p.vx = 0
      p.squash = 1
      p.flap = 0
      p.umbrella = false
      p.ground = p.y
      p.rot = 0
    }

    function beginSlide(p, g) {
      p.state = "slide"
      p.action = "slide"
      p.t = 0
      p.vr = 0
      p.vy = 0
      p.squash = 0.86
      p.flap = 1
      p.umbrella = false
      p.ground = p.y
      if (g) {
        var mag = Math.sqrt(g.dhdx * g.dhdx + g.dhdy * g.dhdy) || 1
        var dx = -g.dhdx / mag
        var dy = -g.dhdy / mag
        p.facing = dx < 0 ? -1 : 1
        p.rot = Math.atan2(dy * p.facing, dx * p.facing)
      }
    }

    function beginWave(w, hole, p) {
      p.state = "wave"
      p.action = "wave"
      p.t = 0
      p.waveT = 0
      p.vr = 0
      p.vy = 0
      p.vx = 0
      p.squash = 1
      p.flap = 1
      p.umbrella = false
      p.ground = p.y
      p.rot = 0
      p.facing = hole.cup && hole.cup.x < p.x ? -1 : 1
      maybeHonk(w)
    }

    function beginHop(w, p) {
      p.state = "hop"
      p.action = "hop"
      p.t = 0
      p.vr = 0
      p.vy = 0
      p.vx = 0
      p.squash = 1
      p.ground = p.y
      maybeHonk(w)
    }

    function beginLook(p, ball) {
      p.state = "look"
      p.action = "look"
      p.t = 0
      p.vr = 0
      p.vy = 0
      p.vx = 0
      p.squash = 1
      p.flap = 0
      p.ground = p.y
      p.rot = 0
      p.facing = ball && ball.x < p.x ? -1 : 1
    }

    function beginBounce(w, hole, p, fy) {
      var row = Math.floor(fy)
      p.state = "bounce"
      p.action = "bounce"
      p.t = 0
      p.vr = 0
      p.vy = 0
      p.vx *= 0.12
      p.rot = 0
      p.squash = 0.66
      p.flap = 0
      p.ground = row + 0.62
      if (p.y < p.ground) p.ground = p.y
      if (p.x < 0.7) p.x = 0.7
      if (p.x > hole.cols - 0.7) p.x = hole.cols - 0.7
      p.y = p.ground
      maybeHonk(w)
    }

    function finishBounce(w, hole, p) {
      var g = E.sampleGradient(hole, p.x, p.y)
      var mag = Math.sqrt(g.dhdx * g.dhdx + g.dhdy * g.dhdy)
      var ball = w.sim && w.sim.ball
      var cup = hole.cup
      var gap = birdGap(p)
      var db = ball ? Math.sqrt((p.x - ball.x) * (p.x - ball.x) + (p.y - ball.y) * (p.y - ball.y)) : 99
      var dc = cup ? Math.sqrt((p.x - cup.x) * (p.x - cup.x) + (p.y - cup.y) * (p.y - cup.y)) : 99
      var aim = w.sim && w.sim.phase === "aim"
      if (p.slideOk && mag >= SLIDE_SLOPE && playableName(E.surfaceAt(hole, p.x, p.y)) && !blocked(w, hole, p, p.x, p.y)) {
        beginSlide(p, g)
        return
      }
      if (p.waveOk && dc > gap && dc < 3.15 && !blocked(w, hole, p, p.x, p.y)) {
        beginWave(w, hole, p)
        return
      }
      if (aim && db > gap && db < 3.35 && !blocked(w, hole, p, p.x, p.y)) {
        if (p.hopOk) {
          beginHop(w, p)
          return
        }
        if (p.lookOk) {
          beginLook(p, ball)
          return
        }
      }
      beginWalk(p)
    }

    function plantWalker(w, hole, p) {
      var spots = safeSpots(w, hole, p)
      if (!spots.length) return false
      var pick = Math.floor(takeU(w) * spots.length)
      if (pick < 0 || pick >= spots.length) pick = 0
      p.x = spots[pick].x
      p.y = spots[pick].y
      p.ground = p.y
      p.state = "walk"
      p.action = "walk"
      p.vx = 0
      p.vy = 0
      p.vr = 0
      p.rot = 0
      p.squash = 1
      p.flap = 0
      p.t = 0
      p.still = false
      p.umbrella = false
      return true
    }

    function plantShow(w, hole, p) {
      var steep = steepSpot(w, hole, p)
      if (steep) {
        p.x = steep.x
        p.y = steep.y
        beginSlide(p, steep.g)
        return
      }
      var cup = hole.cup
      if (cup && p.waveOk) {
        var spots = safeSpots(w, hole, p)
        var i
        for (i = 0; i < spots.length; i++) {
          var d = Math.sqrt((spots[i].x - cup.x) * (spots[i].x - cup.x) + (spots[i].y - cup.y) * (spots[i].y - cup.y))
          if (d > birdGap(p) && d < 2.8) {
            p.x = spots[i].x
            p.y = spots[i].y
            beginWave(w, hole, p)
            return
          }
        }
      }
      plantWalker(w, hole, p)
    }

    function spawnFlock(w, hole) {
      w.penguinRngSeed = ((w.weather && w.weather.seed) || 1) >>> 0
      var list = []
      var i
      for (i = 0; i < PENGUIN_N; i++) list.push(makeFaller(w, hole, i))
      plantWalker(w, hole, list[1])
      plantShow(w, hole, list[2])
      w.penguins = list
    }

    function spawnStill(w, hole) {
      w.penguinRngSeed = (((w.weather && w.weather.seed) || 1) ^ 0x51ed) >>> 0
      var n = 1 + Math.floor(takeU(w) * 3)
      var probe = { size: 1.2 }
      var spots = safeSpots(w, hole, probe)
      var list = []
      var i
      for (i = 0; i < n && spots.length; i++) {
        var pick = Math.floor(takeU(w) * spots.length)
        if (pick < 0 || pick >= spots.length) pick = 0
        var spot = spots[pick]
        var size = rollSize(w)
        list.push({
          x: spot.x,
          y: spot.y,
          vx: 0,
          vy: 0,
          rot: 0,
          vr: 0,
          facing: takeU(w) < 0.5 ? -1 : 1,
          state: "stand",
          action: "stand",
          size: size,
          squash: 1,
          flap: 0,
          waveT: 0,
          umbrella: false,
          land: true,
          t: 0,
          still: true,
          ground: spot.y
        })
        var next = []
        var s
        for (s = 0; s < spots.length; s++) {
          if (Math.abs(spots[s].x - spot.x) < 1.35 && Math.abs(spots[s].y - spot.y) < 1.35) continue
          next.push(spots[s])
        }
        spots = next
      }
      w.penguins = list
    }

    function pushOut(w, hole, p, dt) {
      var guard = 0
      var step = 1.7 * (dt > 0 ? dt : 0.016)
      while (blocked(w, hole, p, p.x, p.y) && guard < 4) {
        guard++
        var ball = w.sim && w.sim.ball
        var gap = birdGap(p)
        var moved = false
        if (ball && typeof ball.x === "number") {
          var dx = p.x - ball.x
          var dy = p.y - ball.y
          if (dx * dx + dy * dy < gap * gap) {
            var d = Math.sqrt(dx * dx + dy * dy) || 0.001
            p.x += (dx / d) * step
            p.y += (dy / d) * step
            moved = true
          }
        }
        if (hole.cup) {
          var cx = p.x - hole.cup.x
          var cy = p.y - hole.cup.y
          if (cx * cx + cy * cy < gap * gap) {
            var cd = Math.sqrt(cx * cx + cy * cy) || 0.001
            p.x += (cx / cd) * step
            p.y += (cy / cd) * step
            moved = true
          }
        }
        if (blocked(w, hole, p, p.x, p.y) && ball && w.sim && w.sim.phase === "aim" && w.aim && !w.overlay && !w.terrain) {
          var ang = w.aim.angle || 0
          var px = -Math.sin(ang)
          var py = Math.cos(ang)
          var side = (p.x - ball.x) * px + (p.y - ball.y) * py
          if (side < 0) {
            px = -px
            py = -py
          }
          p.x += px * step
          p.y += py * step
          moved = true
        }
        if (!moved) break
      }
      if (guard) p.ground = p.y
    }

    function recycleBird(w, hole, list, i) {
      list[i] = makeFaller(w, hole, i)
    }

    function stepBird(w, hole, list, i, dt) {
      var p = list[i]
      if (!p) return
      if (!(p.size > 0)) p.size = 1
      if (p.still) return
      var cols = hole.cols
      var rows = hole.rows
      if (p.state === "fall") {
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.rot += (p.vr || 0) * dt
        if (p.x < 0.45) {
          p.x = 0.45
          p.vx = Math.abs(p.vx || 0.2)
        } else if (p.x > cols - 0.45) {
          p.x = cols - 0.45
          p.vx = -Math.abs(p.vx || 0.2)
        }
        if (p.umbrella) {
          p.action = "umbrella"
          p.flap = 0
          p.squash = 1
        } else {
          p.action = "flap"
          p.flap = Math.sin((w.simTime || 0) * 16 + i * 1.4)
          p.squash = 1
        }
        var fy = p.y + p.size * 0.4
        if (p.land && p.vy > 0 && fy >= 0 && fy < rows && playableName(E.surfaceAt(hole, p.x, fy))) {
          beginBounce(w, hole, p, fy)
          return
        }
        if (p.y > rows + 1.15) recycleBird(w, hole, list, i)
        return
      }
      if (p.state !== "fall") pushOut(w, hole, p, dt)
      if (p.state === "bounce") {
        p.t += dt
        var u = p.t / 0.28
        if (u < 0.34) p.squash = 0.66
        else if (u < 0.68) p.squash = 1.24
        else p.squash = 1.04
        p.y = p.ground - Math.sin(Math.min(u, 1) * Math.PI) * 0.11
        p.action = "bounce"
        p.rot = 0
        p.flap = 0
        if (p.t >= 0.28) finishBounce(w, hole, p)
        pushOut(w, hole, p, dt)
        return
      }
      if (p.state === "slide") {
        var g = E.sampleGradient(hole, p.x, p.y)
        var mag = Math.sqrt(g.dhdx * g.dhdx + g.dhdy * g.dhdy)
        p.t += dt
        if (!(mag >= 0.04) || p.t > 1.2) {
          beginWalk(p)
          return
        }
        var dx = -g.dhdx / mag
        var dy = -g.dhdy / mag
        var nx = p.x + dx * 1.85 * dt
        var ny = p.y + dy * 1.85 * dt
        if (nx < -0.8 || nx > cols + 0.8 || ny < -0.8 || ny > rows + 0.8) {
          recycleBird(w, hole, list, i)
          return
        }
        if (blocked(w, hole, p, nx, ny)) {
          beginWalk(p)
          return
        }
        var surf = E.surfaceAt(hole, nx, ny)
        if (!playableName(surf)) {
          if (p.t > 0.18) recycleBird(w, hole, list, i)
          else beginWalk(p)
          return
        }
        p.x = nx
        p.y = ny
        p.ground = ny
        p.facing = dx < 0 ? -1 : 1
        p.rot = Math.atan2(dy * p.facing, dx * p.facing)
        p.action = "slide"
        p.squash = 0.84
        p.flap = 1
        return
      }
      if (p.state === "wave") {
        p.t += dt
        p.waveT = p.t
        p.action = "wave"
        p.flap = Math.sin(p.t * 9)
        p.rot = Math.sin(p.t * 3) * 0.08
        p.squash = 1
        p.y = p.ground
        if (hole.cup) p.facing = hole.cup.x < p.x ? -1 : 1
        if (p.t > 1.15) beginWalk(p)
        pushOut(w, hole, p, dt)
        return
      }
      if (p.state === "look" || p.state === "hop") {
        if (!w.sim || w.sim.phase !== "aim") {
          beginWalk(p)
          return
        }
        p.t += dt
        var ball = w.sim.ball
        if (ball) p.facing = ball.x < p.x ? -1 : 1
        if (p.state === "hop") {
          var hop = p.t * 7
          p.action = "hop"
          p.squash = 1 + Math.sin(hop) * 0.16
          p.y = p.ground - Math.abs(Math.sin(hop)) * 0.09
          p.flap = Math.sin(hop) * 0.45
          p.rot = 0
          if (p.t > 0.72) beginWalk(p)
        } else {
          p.action = "look"
          p.squash = 1
          p.flap = 0
          p.y = p.ground
          p.rot = Math.sin((w.simTime || 0) * 2.2 + i) * 0.06
          if (p.t > 1.05) beginWalk(p)
        }
        pushOut(w, hole, p, dt)
        return
      }
      var phase = (w.simTime || 0) * 8 + i * 1.3
      p.state = "walk"
      p.action = "walk"
      p.rot = Math.sin(phase) * 0.32
      p.squash = 1 + Math.sin(phase * 2) * 0.06
      p.flap = Math.sin(phase) * 0.35
      if (typeof p.ground !== "number") p.ground = p.y
      var wob = Math.sin(phase) * 0.03
      var speed = 0.7
      var nx = p.x + (p.facing < 0 ? -1 : 1) * speed * dt
      var ny = p.ground + wob
      if (nx < -0.2 || nx > cols + 0.2 || ny > rows + 0.35) {
        recycleBird(w, hole, list, i)
        return
      }
      var groundSurf = E.surfaceAt(hole, nx, p.ground)
      if (!playableName(groundSurf)) {
        var edge = nx < 1.2 || nx > cols - 1.2 || p.ground < 1.2 || p.ground > rows - 1.2
        if (edge) recycleBird(w, hole, list, i)
        else p.facing = p.facing < 0 ? 1 : -1
        return
      }
      if (blocked(w, hole, p, nx, ny)) {
        p.facing = p.facing < 0 ? 1 : -1
        p.y = p.ground
        pushOut(w, hole, p, dt)
        return
      }
      p.x = nx
      p.y = ny
      pushOut(w, hole, p, dt)
      p.t += dt
      if (p.t > 0.85) {
        p.t = 0
        var roll = takeU(w)
        var ball2 = w.sim && w.sim.ball
        var cup2 = hole.cup
        var gap2 = birdGap(p)
        var db2 = ball2 ? Math.sqrt((p.x - ball2.x) * (p.x - ball2.x) + (p.y - ball2.y) * (p.y - ball2.y)) : 99
        var dc2 = cup2 ? Math.sqrt((p.x - cup2.x) * (p.x - cup2.x) + (p.y - cup2.y) * (p.y - cup2.y)) : 99
        var g2 = E.sampleGradient(hole, p.x, p.y)
        var mag2 = Math.sqrt(g2.dhdx * g2.dhdx + g2.dhdy * g2.dhdy)
        if (roll < 0.28 && p.waveOk && dc2 > gap2 && dc2 < 3.15 && !blocked(w, hole, p, p.x, p.y))
          beginWave(w, hole, p)
        else if (roll < 0.48 && w.sim && w.sim.phase === "aim" && p.hopOk && db2 > gap2 && db2 < 3.3 && !blocked(w, hole, p, p.x, p.y))
          beginHop(w, p)
        else if (roll < 0.62 && w.sim && w.sim.phase === "aim" && p.lookOk && db2 > gap2 && db2 < 3.3 && !blocked(w, hole, p, p.x, p.y))
          beginLook(p, ball2)
        else if (roll < 0.78 && p.slideOk && mag2 >= SLIDE_SLOPE && !blocked(w, hole, p, p.x, p.y))
          beginSlide(p, g2)
      }
    }

    function tickPenguins(w, hole, dt) {
      if (!w.weather || w.weather.type !== "penguins" || !hole) {
        if (w.penguins && w.penguins.length) w.penguins = []
        return
      }
      if (w.overlay || w.screen !== "play") return
      if (w.reduceMotion) {
        var calm = w.penguins && w.penguins.length && w.penguins[0] && w.penguins[0].still
        if (!calm) spawnStill(w, hole)
        return
      }
      if (!w.penguins || !w.penguins.length || (w.penguins[0] && w.penguins[0].still))
        spawnFlock(w, hole)
      var list = w.penguins
      if (!list) return
      if (list.length > 8) list.length = 8
      var step = dt > 0 && dt < 0.25 ? dt : 0.016
      var i
      for (i = 0; i < list.length; i++) stepBird(w, hole, list, i, step)
    }

    function placeBall(w, keepWind) {
      var hole = holeAt(w)
      if (!hole) return
      var spot = E.nearestOpen(hole, hole.tee.x, hole.tee.y)
      w.sim = {
        ball: { x: spot.x, y: spot.y, vx: 0, vy: 0, spin: 0 },
        phase: "aim",
        strokes: 0,
        hazardKind: "",
        trail: []
      }
      w.shotOrigin = { x: spot.x, y: spot.y }
      if (!keepWind) w.wind = windFor(w, hole)
      w.weather = weatherFor(w)
      w.simTime = 0
      w.penguins = []
      w.penguinHonkAt = -10
      var ang = Math.atan2(hole.cup.y - spot.y, hole.cup.x - spot.x)
      w.aim = { active: false, angle: ang, power: 0, charging: false }
      w.sinkT = 0
      w.hazardT = 0
      w.rollSteps = 0
      w.acc = 0
      w.holeShown = false
      w.finished = false
      w.holeWord = ""
      w.message = ""
      w.messageT = 0
      w.preview = []
      w.previewEnd = ""
      w.terrain = false
      w.cheer = null
      w.cheerBits = []
      w.lastLie = R.lieName(E.surfaceAt(hole, spot.x, spot.y))
      w.inspect = { x: hole.cols / 2, y: hole.rows / 2, zoom: 1 }
      bump(w)
    }

    function beginCourse(w, course, editorReturn, seed) {
      w.course = C.cloneCourse(course)
      w.holeIndex = 0
      w.scores = []
      w.practice = false
      w.marks = { holes: {}, total: false }
      w.cheer = null
      w.cheerBits = []
      w.returnToEditor = !!editorReturn
      w.overlay = ""
      w.screen = "play"
      w.confirmDelete = ""
      w.roundSeed = (seed >>> 0) || 1
      w.settings.lastCourse = w.course.id
      w.transition = null
      w.lastEffect = ""
      markSave(w)
      placeBall(w, false)
      beginIntro(w)
      sfx(w, "tick")
    }

    function startCourse(w, course, seed) {
      if (!course) return
      beginCourse(w, course, false, seed == null ? ((Date.now() ^ (Math.floor(Math.random() * 0x7fffffff))) >>> 0) || 1 : seed)
    }

    function startId(w, id, seed) {
      var builtin = Courses.byId(id)
      if (builtin) return startCourse(w, builtin, seed)
      for (var i = 0; i < w.customs.length; i++) {
        if (w.customs[i].id === id) return startCourse(w, w.customs[i], seed)
      }
    }

    function stepOnce(w, hole) {
      var res
      if (E.affectsPhysics(w.weather)) res = E.stepBall(hole, w.sim.ball, w.wind, STEP, w.weather, w.simTime || 0)
      else res = E.stepBall(hole, w.sim.ball, w.wind, STEP)
      w.simTime = (w.simTime || 0) + STEP
      w.rollSteps++
      var trail = w.sim.trail
      trail.push({ x: w.sim.ball.x, y: w.sim.ball.y })
      if (trail.length > 8) trail.shift()
      if (res.impact > 1.2) {
        w.trauma = Math.min(1, w.trauma + Math.min(0.45, res.impact * 0.05))
        sfx(w, "wall")
        burst(w, w.sim.ball.x, w.sim.ball.y, "spark", 3)
      }
      if (res.sandEnter) {
        sfx(w, "sand")
        burst(w, w.sim.ball.x, w.sim.ball.y, "sand", 4)
      }
      if (res.sunk) return sink(w, hole)
      if (res.hazard) return hazard(w, res.hazard)
      if (res.rest || w.rollSteps > 1080) return rest(w, hole)
    }

    function sink(w, hole) {
      w.sim.phase = "sunk"
      w.sim.ball.x = hole.cup.x
      w.sim.ball.y = hole.cup.y
      w.sim.ball.vx = 0
      w.sim.ball.vy = 0
      w.sinkT = 0
      w.trauma = Math.min(1, w.trauma + 0.62)
      sfx(w, "cup")
      burst(w, hole.cup.x, hole.cup.y, "confetti", 16)
      bump(w)
    }

    function hazard(w, kind) {
      w.sim.phase = "hazard"
      w.sim.hazardKind = kind
      w.hazardT = 0.85
      w.message = kind === "water" ? "In the water. Replay from the last lie." : "Out of bounds. Replay from the last lie."
      w.messageT = 1.6
      w.trauma = Math.min(1, w.trauma + 0.4)
      if (kind === "water") {
        sfx(w, "splash")
        burst(w, w.sim.ball.x, w.sim.ball.y, "splash", 12)
      } else {
        sfx(w, "wall")
      }
      bump(w)
    }

    function rest(w, hole) {
      w.sim.phase = "aim"
      w.sim.ball.vx = 0
      w.sim.ball.vy = 0
      w.rollSteps = 0
      w.acc = 0
      w.lastLie = R.lieName(E.surfaceAt(hole, w.sim.ball.x, w.sim.ball.y))
      bump(w)
    }

    function tick(w, frameDt) {
      tickIntro(w, frameDt)
      if (w.transition) {
        if (!motionOn(w)) {
          w.transition = null
        } else {
          var stepMs = frameDt > 0 && frameDt < 0.25 ? frameDt : STEP
          w.transition.elapsed += stepMs * 1000
          if (w.transition.elapsed >= w.transition.dur) w.transition = null
          return
        }
      }
      var dt = frameDt > 0 && frameDt < 0.25 ? frameDt : STEP
      if (w.swingT > 0) w.swingT = Math.max(0, w.swingT - dt)
      if (w.messageT > 0) w.messageT = Math.max(0, w.messageT - dt)
      if (w.cheer && w.cheer.t > 0) {
        w.cheer.t = Math.max(0, w.cheer.t - dt)
        var bits = w.cheerBits || []
        if (!w.reduceMotion) {
          for (var b = 0; b < bits.length; b++) {
            bits[b].x += bits[b].vx * dt
            bits[b].y += bits[b].vy * dt
            bits[b].vy += 0.4 * dt
            bits[b].life -= dt
          }
        }
        if (w.cheer.t <= 0) {
          w.cheer = null
          w.cheerBits = []
        }
      }
      if (w.trauma > 0) w.trauma = Math.max(0, w.trauma - dt * 1.4)
      if (w.aim.charging && w.screen === "play" && w.sim.phase === "aim" && !w.overlay && !w.terrain && !w.intro) {
        w.aim.power = clamp(w.aim.power + dt * 0.72, 0, 1)
        w.aim.active = w.aim.power > 0.03
      }
      var hole = holeAt(w)
      if (w.screen === "play" && !w.overlay && hole && w.sim.phase !== "rolling")
        w.simTime = (w.simTime || 0) + dt
      if (w.screen === "play" && !w.overlay && hole && w.sim.phase === "rolling" && !w.intro) {
        w.acc += dt
        var n = 0
        while (w.acc >= STEP - 1e-12 && n < 24 && w.sim.phase === "rolling") {
          w.acc -= STEP
          n++
          stepOnce(w, hole)
        }
      }
      if (w.screen === "play" && hole && w.sim.phase === "hazard") {
        w.hazardT -= dt
        if (w.hazardT <= 0) {
          var spot = E.nearestOpen(hole, w.shotOrigin.x, w.shotOrigin.y)
          w.sim.ball.x = spot.x
          w.sim.ball.y = spot.y
          w.sim.ball.vx = 0
          w.sim.ball.vy = 0
          w.sim.phase = "aim"
          w.sim.hazardKind = ""
          w.sim.trail = []
          w.acc = 0
          w.lastLie = R.lieName(E.surfaceAt(hole, spot.x, spot.y))
          bump(w)
        }
      }
      if (w.screen === "play" && hole && w.sim.phase === "sunk") {
        w.sinkT = Math.min(1, w.sinkT + dt / 0.42)
        if (w.sinkT >= 1 && !w.holeShown && !w.overlay) {
          w.holeShown = true
          w.holeWord = R.scoreWord(w.sim.strokes, hole.par)
          w.overlay = "hole"
          noteCheer(w, hole)
          bump(w)
        }
      }
      if (restOverlay(w)) bump(w)
      if (w.screen === "play" && hole && w.sim.phase === "aim" && w.aim.active && !w.terrain && !w.overlay && !w.intro && w.aim.power > 0.03) {
        var prev = E.affectsPhysics(w.weather)
          ? E.predict(hole, w.sim.ball, w.aim.angle, w.aim.power, w.wind, w.weather, w.simTime || 0)
          : E.predict(hole, w.sim.ball, w.aim.angle, w.aim.power, w.wind)
        w.preview = prev.pts
        w.previewEnd = prev.end
      } else if (!w.aim.active) {
        w.preview = []
        w.previewEnd = ""
      }
      for (var i = w.particles.length - 1; i >= 0; i--) {
        var p = w.particles[i]
        p.life -= dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        if (p.life <= 0) w.particles.splice(i, 1)
      }
      if (hole) tickPenguins(w, hole, dt)
    }

    function shoot(w) {
      if (inTransition(w) || inIntro(w)) return false
      var hole = holeAt(w)
      if (!hole || w.overlay || w.terrain || w.screen !== "play" || w.sim.phase !== "aim") return false
      if (w.aim.power < 0.05) {
        w.aim.active = false
        w.aim.power = 0
        w.aim.charging = false
        bump(w)
        return false
      }
      var sp = E.launchSpeed(w.aim.power)
      w.shotOrigin = { x: w.sim.ball.x, y: w.sim.ball.y }
      w.sim.ball.vx = Math.cos(w.aim.angle) * sp
      w.sim.ball.vy = Math.sin(w.aim.angle) * sp
      w.sim.phase = "rolling"
      w.sim.strokes += 1
      w.sim.trail = []
      w.rollSteps = 0
      w.acc = 0
      w.swingT = 0.16
      sfx(w, "putt")
      w.aim.active = false
      w.aim.charging = false
      w.aim.power = 0
      w.preview = []
      bump(w)
      return true
    }

    function aimFromDrag(w, dx, dy) {
      if (inTransition(w) || inIntro(w)) return false
      var hole = holeAt(w)
      if (!hole || w.terrain || w.sim.phase !== "aim" || w.overlay || w.screen !== "play") return
      var dist = Math.hypot(dx, dy)
      w.aim.active = true
      w.aim.charging = false
      w.aim.power = clamp(dist / 148, 0, 1)
      if (dist > 4) w.aim.angle = Math.atan2(-dy, -dx)
      bump(w)
    }

    function nudgeAim(w, delta) {
      if (inTransition(w) || inIntro(w)) return
      if (w.screen !== "play" || w.sim.phase !== "aim" || w.overlay || w.terrain) return
      w.aim.angle += delta
      w.aim.active = w.aim.power > 0.03
      bump(w)
    }

    function nudgePower(w, delta) {
      if (inTransition(w) || inIntro(w)) return
      if (w.screen !== "play" || w.sim.phase !== "aim" || w.overlay || w.terrain) return
      w.aim.power = clamp(w.aim.power + delta, 0, 1)
      w.aim.active = w.aim.power > 0.03
      bump(w)
    }

    function setCharging(w, on) {
      if (inTransition(w) || inIntro(w)) return false
      if (w.screen !== "play" || w.overlay || w.terrain) return
      var next = !!on
      // A tap can be released before the next tick. The press itself has to
      // move the meter, or Enter after the first putt looks dead.
      if (next && !w.aim.charging && w.sim.phase === "aim") {
        w.aim.power = clamp(w.aim.power + 0.125, 0, 1)
        w.aim.active = w.aim.power > 0.03
      }
      w.aim.charging = next
      bump(w)
    }

    function restartHole(w) {
      if (w) w.intro = null
      if (inTransition(w)) return
      if (w.screen !== "play") return
      w.overlay = ""
      w.transition = null
      placeBall(w, true)
    }

    function freshMarks(w) {
      if (!w.marks || !w.marks.holes) w.marks = { holes: {}, total: false }
      return w.marks
    }

    function raiseCheer(w, text) {
      w.cheer = { text: text, t: 1 }
      if (w.reduceMotion) {
        w.cheerBits = []
      } else {
        var bits = []
        for (var i = 0; i < 16; i++) {
          var a = (i / 16) * Math.PI * 2
          bits.push({
            x: 0.5,
            y: 0.4,
            vx: Math.cos(a) * (0.22 + (i % 3) * 0.06),
            vy: Math.sin(a) * 0.16 - 0.3,
            life: 1,
            ink: i % 3
          })
        }
        w.cheerBits = bits
        var hole = holeAt(w)
        if (hole) burst(w, hole.cup.x, hole.cup.y, "confetti", 14)
      }
      sfx(w, "cheer")
    }

    function noteCheer(w, hole) {
      if (!hole || !w.sim) return
      var strokes = w.sim.strokes
      var par = hole.par
      if (strokes <= 1) raiseCheer(w, "Hole in one")
      else if (strokes - par <= -2) raiseCheer(w, strokes - par <= -3 ? "Albatross" : "Eagle")
    }

    function recordHoleBest(w, hole, strokes) {
      if (w.practice) return
      var id = w.course.id
      if (!w.best[id]) w.best[id] = { total: null, holes: {} }
      var prev = w.best[id].holes[hole.id]
      if (prev == null || strokes < prev) {
        w.best[id].holes[hole.id] = strokes
        freshMarks(w).holes[hole.id] = true
      }
    }

    function advance(w) {
      if (w) w.intro = null
      if (inTransition(w)) return
      var hole = holeAt(w)
      var course = w.course
      if (!hole || !course || w.screen !== "play") return
      if (w.sim.phase !== "sunk" && w.overlay !== "hole") return
      if (w.practice) {
        w.overlay = ""
        w.transition = null
        placeBall(w, false)
        return
      }
      w.scores[w.holeIndex] = w.sim.strokes
      recordHoleBest(w, hole, w.sim.strokes)
      markSave(w)
      if (w.returnToEditor) {
        w.overlay = ""
        w.screen = "editor"
        w.returnToEditor = false
        w.transition = null
        bump(w)
        return
      }
      if (w.holeIndex + 1 >= course.holes.length) {
        var total = 0
        for (var i = 0; i < w.scores.length; i++) total += w.scores[i] || 0
        var row = w.best[course.id] || { total: null, holes: {} }
        if (row.total == null || total < row.total) {
          row.total = total
          freshMarks(w).total = true
          raiseCheer(w, "New best")
        }
        w.best[course.id] = row
        w.finished = true
        w.overlay = "card"
        w.transition = null
        bump(w)
        return
      }
      var outgoing = null
      var fromBall = w.sim && w.sim.ball ? { x: w.sim.ball.x, y: w.sim.ball.y } : { x: 0, y: 0 }
      if (motionOn(w)) outgoing = C.cloneHole(hole)
      w.holeIndex += 1
      w.overlay = ""
      placeBall(w, false)
      if (!outgoing || !api.motion) {
        w.transition = null
        return
      }
      var prev = w.lastEffect || ""
      var seed = api.motion.effectSeed(w.course.id, w.holeIndex, w.roundSeed)
      var effect = api.motion.pickEffect(seed, prev)
      w.lastEffect = effect
      w.transition = {
        effect: effect,
        elapsed: 0,
        dur: api.motion.effectDuration(effect),
        fromCols: outgoing.cols,
        fromRows: outgoing.rows,
        fromHole: outgoing,
        ballX: fromBall.x,
        ballY: fromBall.y
      }
    }

    function pickup(w) {
      var hole = holeAt(w)
      if (!hole || w.screen !== "play" || w.sim.phase === "sunk") return
      w.sim.strokes = Math.max(w.sim.strokes, hole.par + 3)
      w.sim.phase = "sunk"
      w.sinkT = 1
      w.holeShown = true
      w.holeWord = "Picked up"
      w.overlay = "hole"
      bump(w)
    }

    function toggleTerrain(w) {
      if (inTransition(w) || inIntro(w)) return false
      if (w.screen !== "play" || w.sim.phase === "rolling") return
      var hole = holeAt(w)
      w.terrain = !w.terrain
      w.aim.active = false
      w.aim.charging = false
      w.preview = []
      if (w.terrain && hole) w.inspect = { x: hole.cols / 2, y: hole.rows / 2, zoom: 1 }
      sfx(w, "tick")
      bump(w)
    }

    function panInspect(w, dx, dy) {
      var hole = holeAt(w)
      if (!hole) return
      w.inspect.x = clamp(w.inspect.x + dx, 0, hole.cols)
      w.inspect.y = clamp(w.inspect.y + dy, 0, hole.rows)
    }

    function zoomInspect(w, factor) {
      w.inspect.zoom = clamp(w.inspect.zoom * factor, 0.6, 3)
    }

    // A sunk ball with no menu is a dead course: the ball is not in aim, so
    // Putt, drag, and aim all refuse, and nothing on screen says why. A sunk
    // hole always rests on a menu. A finished course rests on the main menu
    // (Retry hole, Course picker, Records); any other sunk hole rests on the
    // hole card (Next hole, Retry, Scorecard, Course picker). Every path that
    // clears the overlay lands back here, and tick re-checks it.
    function restingName(w) {
      return w.finished ? "pause" : "hole"
    }

    function restOverlay(w) {
      if (w.overlay || w.transition) return false
      if (w.screen !== "play" || !w.sim || w.sim.phase !== "sunk" || !w.holeShown) return false
      w.overlay = restingName(w)
      return true
    }

    function setOverlay(w, name) {
      if (w && w.intro) w.intro = null
      w.overlay = name || ""
      restOverlay(w)
      bump(w)
    }

    function closeOverlay(w) {
      if (w && w.intro) {
        w.intro = null
        bump(w)
      }
      if (!w.overlay) return false
      // The resting menu is not dismissed. Its own rows are the ways out.
      if (w.overlay === restingName(w) && w.screen === "play" && w.sim && w.sim.phase === "sunk" && w.holeShown) return false
      w.overlay = ""
      restOverlay(w)
      bump(w)
      return true
    }

    function quitRound(w) {
      w.practice = false
      w.finished = false
      w.overlay = ""
      w.screen = w.returnToEditor ? "editor" : "picker"
      w.returnToEditor = false
      w.aim.active = false
      w.aim.charging = false
      w.transition = null
      w.intro = null
      bump(w)
    }

    function findCourse(w, id) {
      if (!id) return null
      var builtin = Courses.byId(id)
      if (builtin) return builtin
      var i = customIndex(w, id)
      if (i >= 0) return w.customs[i]
      if (w.course && w.course.id === id) return w.course
      return null
    }

    function openPractice(w, id) {
      if (!findCourse(w, id)) return
      w.practiceCourse = id
      w.overlay = "practice"
      bump(w)
    }

    function startPractice(w, courseId, holeIndex, seed) {
      var course = findCourse(w, courseId || w.practiceCourse)
      if (!course || !course.holes || !course.holes.length) return
      var idx = holeIndex | 0
      if (idx < 0 || idx >= course.holes.length) return
      w.course = C.cloneCourse(course)
      w.holeIndex = idx
      w.scores = []
      w.practice = true
      w.practiceCourse = course.id
      w.returnToEditor = false
      w.marks = { holes: {}, total: false }
      w.cheer = null
      w.cheerBits = []
      w.overlay = ""
      w.screen = "play"
      w.confirmDelete = ""
      w.roundSeed = (seed >>> 0) || ((Date.now() ^ (Math.floor(Math.random() * 0x7fffffff))) >>> 0) || 1
      w.transition = null
      w.lastEffect = ""
      placeBall(w, false)
      beginIntro(w)
      sfx(w, "tick")
    }

    function leavePractice(w) {
      w.practice = false
      w.overlay = ""
      w.screen = "picker"
      w.scores = []
      w.cheer = null
      w.cheerBits = []
      w.aim.active = false
      w.aim.charging = false
      w.transition = null
      w.intro = null
      bump(w)
    }

    function openRecords(w) {
      w.recordsId = ""
      w.overlay = "records"
      bump(w)
    }

    function showRecord(w, id) {
      if (!findCourse(w, id)) return
      w.recordsId = id
      w.overlay = "record"
      bump(w)
    }

    function backRecords(w) {
      if (w.overlay === "record") {
        w.recordsId = ""
        w.overlay = "records"
        bump(w)
        return
      }
      w.recordsId = ""
      w.overlay = ""
      bump(w)
    }

    function practiceHoles(w) {
      var course = findCourse(w, w.practiceCourse)
      if (!course) return []
      var out = []
      for (var i = 0; i < course.holes.length; i++) {
        out.push({ index: i, name: course.holes[i].name, par: course.holes[i].par })
      }
      return out
    }

    function recordCourses(w) {
      var list = courseList(w)
      var out = []
      for (var i = 0; i < list.length; i++) {
        var row = list[i]
        var rel = row.best == null ? "" : R.relLabel(row.best, row.par)
        out.push({ id: row.id, name: row.name, par: row.par, best: row.best, rel: rel })
      }
      return out
    }

    function recordHoles(w) {
      var course = findCourse(w, w.recordsId)
      if (!course) return []
      var stored = w.best[course.id]
      var holes = stored && stored.holes ? stored.holes : {}
      var out = []
      for (var i = 0; i < course.holes.length; i++) {
        var h = course.holes[i]
        var n = holes[h.id]
        var strokes = typeof n === "number" ? n : null
        out.push({
          name: h.name,
          par: h.par,
          best: strokes,
          rel: strokes == null ? "" : R.relLabel(strokes, h.par)
        })
      }
      return out
    }

    function freshId(w) {
      var id = C.newId(Math.random)
      var guard = 0
      while (guard++ < 8 && (Courses.byId(id) || customIndex(w, id) >= 0)) id = C.newId(Math.random)
      return id
    }

    function customIndex(w, id) {
      for (var i = 0; i < w.customs.length; i++) if (w.customs[i].id === id) return i
      return -1
    }

    function remember(w) {
      if (!w.course || String(w.course.id).indexOf("builtin-") === 0) return
      var copy = C.cloneCourse(w.course)
      var i = customIndex(w, copy.id)
      if (i >= 0) w.customs[i] = copy
      else if (w.customs.length < MAX_COURSES) w.customs.push(copy)
      else {
        w.status = "Course list is full."
        bump(w)
        return
      }
      w.editor.dirty = false
      w.status = "Saved"
      markSave(w)
      bump(w)
    }

    function enterEditor(w) {
      if (!w.allowEditor) {
        w.status = "The editor is in the window and full screen."
        bump(w)
        return
      }
      var hole = holeAt(w)
      w.screen = "editor"
      w.overlay = ""
      w.returnToEditor = false
      w.editor.tool = "green"
      w.editor.undo = []
      w.editor.redo = []
      w.editor.dirty = false
      w.editor.stroking = false
      if (hole) {
        w.editor.cursorC = clamp(Math.floor(hole.tee.x), 0, hole.cols - 1)
        w.editor.cursorR = clamp(Math.floor(hole.tee.y), 0, hole.rows - 1)
      }
      bump(w)
    }

    function openEditorNew(w) {
      if (!w.allowEditor) {
        w.status = "The editor is in the window and full screen."
        bump(w)
        return
      }
      if (w.customs.length >= MAX_COURSES) {
        w.status = "Course list is full."
        bump(w)
        return
      }
      var course = {
        version: 1,
        id: freshId(w),
        name: "New course",
        author: "You",
        windForward: false,
        holes: [Courses.emptyHole(1)]
      }
      // Stay out of the saved list until the user presses Save.
      w.course = course
      w.holeIndex = 0
      enterEditor(w)
      w.editor.dirty = true
      w.status = ""
      bump(w)
    }

    function editCopy(w, id) {
      if (!w.allowEditor) {
        w.status = "The editor is in the window and full screen."
        bump(w)
        return
      }
      var src = Courses.byId(id)
      if (!src) {
        var i = customIndex(w, id)
        if (i >= 0) src = w.customs[i]
      }
      if (!src) return
      if (String(src.id).indexOf("builtin-") === 0) {
        if (w.customs.length >= MAX_COURSES) {
          w.status = "Course list is full."
          bump(w)
          return
        }
        var course = C.cloneCourse(src)
        course.id = freshId(w)
        course.author = "You"
        var name = course.name + " copy"
        course.name = name.length > C.COURSE_NAME ? course.name.slice(0, C.COURSE_NAME - 5) + " copy" : name
        w.customs.push(C.cloneCourse(course))
        w.course = course
        w.holeIndex = 0
        enterEditor(w)
        markSave(w)
        return
      }
      w.course = C.cloneCourse(src)
      w.holeIndex = 0
      enterEditor(w)
    }

    function playtest(w) {
      if (!w.course || w.screen !== "editor") return
      remember(w)
      w.returnToEditor = true
      w.scores = []
      w.overlay = ""
      w.screen = "play"
      w.roundSeed = ((Date.now() ^ (Math.floor(Math.random() * 0x7fffffff))) >>> 0) || 1
      placeBall(w, false)
    }

    function leaveEditor(w) {
      remember(w)
      w.screen = "picker"
      w.overlay = ""
      w.status = "Course saved on this device."
      bump(w)
    }

    function selectHole(w, index) {
      if (!w.course) return
      w.holeIndex = clamp(index | 0, 0, w.course.holes.length - 1)
      var hole = holeAt(w)
      if (hole && w.screen === "editor") {
        w.editor.cursorC = clamp(Math.floor(hole.tee.x), 0, hole.cols - 1)
        w.editor.cursorR = clamp(Math.floor(hole.tee.y), 0, hole.rows - 1)
        w.editor.undo = []
        w.editor.redo = []
      }
      bump(w)
    }

    function addHole(w) {
      if (!w.course || w.screen !== "editor" || w.course.holes.length >= 18) return
      var n = w.course.holes.length + 1
      w.course.holes.push(Courses.emptyHole(n))
      w.holeIndex = w.course.holes.length - 1
      w.editor.undo = []
      w.editor.redo = []
      w.editor.dirty = true
      markSave(w)
      bump(w)
    }

    function duplicateHole(w) {
      var hole = holeAt(w)
      if (!w.course || !hole || w.screen !== "editor" || w.course.holes.length >= 18) return
      var copy = C.cloneHole(hole)
      copy.id = "h" + C.newId(Math.random)
      var name = hole.name + " copy"
      copy.name = name.length > C.HOLE_NAME ? hole.name.slice(0, C.HOLE_NAME - 5) + " copy" : name
      w.course.holes.splice(w.holeIndex + 1, 0, copy)
      w.holeIndex += 1
      w.editor.dirty = true
      markSave(w)
      bump(w)
    }

    function deleteHole(w) {
      if (!w.course || w.screen !== "editor" || w.course.holes.length <= 1) return
      w.course.holes.splice(w.holeIndex, 1)
      w.holeIndex = Math.min(w.holeIndex, w.course.holes.length - 1)
      w.editor.undo = []
      w.editor.redo = []
      w.editor.dirty = true
      markSave(w)
      bump(w)
    }

    function pushUndo(w) {
      var hole = holeAt(w)
      if (!hole) return
      if (w.editor.stroking && w.editor.undo.length) return
      w.editor.undo.push(C.cloneHole(hole))
      if (w.editor.undo.length > 40) w.editor.undo.shift()
      w.editor.redo = []
    }

    function paintCell(hole, c, r, tool) {
      if (c < 0 || r < 0 || c >= hole.cols || r >= hole.rows) return
      var i = r * hole.cols + c
      if (tool === "raise") {
        hole.heights[i] = clamp(Math.round(hole.heights[i] || 0) + 1, 0, 8)
        return
      }
      if (tool === "lower") {
        hole.heights[i] = clamp(Math.round(hole.heights[i] || 0) - 1, 0, 8)
        return
      }
      if (tool === "tee") {
        hole.tee = { x: c + 0.5, y: r + 0.5 }
        var s = hole.surfaces[i]
        if (s === "wall" || s === "void" || s === "water") hole.surfaces[i] = "green"
        return
      }
      if (tool === "cup") {
        hole.cup = { x: c + 0.5, y: r + 0.5 }
        var s2 = hole.surfaces[i]
        if (s2 === "wall" || s2 === "void" || s2 === "water") hole.surfaces[i] = "green"
        return
      }
      hole.surfaces[i] = tool
    }

    function resizeHole(hole, dCols, dRows) {
      var cols = clamp(hole.cols + dCols, 5, 24)
      var rows = clamp(hole.rows + dRows, 6, 32)
      if (cols === hole.cols && rows === hole.rows) return
      var surfaces = []
      var heights = []
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          if (r < hole.rows && c < hole.cols) {
            surfaces.push(hole.surfaces[r * hole.cols + c] || "green")
            heights.push(hole.heights[r * hole.cols + c] || 0)
          } else {
            var edge = r === 0 || c === 0 || r === rows - 1 || c === cols - 1
            surfaces.push(edge ? "wall" : "green")
            heights.push(0)
          }
        }
      }
      hole.cols = cols
      hole.rows = rows
      hole.surfaces = surfaces
      hole.heights = heights
      hole.tee.x = clamp(hole.tee.x, 1.2, cols - 1.2)
      hole.tee.y = clamp(hole.tee.y, 1.2, rows - 1.2)
      hole.cup.x = clamp(hole.cup.x, 1.2, cols - 1.2)
      hole.cup.y = clamp(hole.cup.y, 1.2, rows - 1.2)
    }

    function resizeCurrent(w, dCols, dRows) {
      var hole = holeAt(w)
      if (!hole || w.screen !== "editor") return
      pushUndo(w)
      resizeHole(hole, dCols, dRows)
      w.editor.cursorC = clamp(w.editor.cursorC, 0, hole.cols - 1)
      w.editor.cursorR = clamp(w.editor.cursorR, 0, hole.rows - 1)
      w.editor.dirty = true
      bump(w)
    }

    function setTool(w, tool) {
      if (TOOLS.indexOf(tool) < 0) return
      w.editor.tool = tool
      sfx(w, "tick")
      bump(w)
    }

    function cycleTool(w, dir) {
      var i = TOOLS.indexOf(w.editor.tool)
      if (i < 0) i = 0
      var n = TOOLS.length
      w.editor.tool = TOOLS[(i + (dir < 0 ? n - 1 : 1)) % n]
      bump(w)
    }

    function editorMove(w, dc, dr) {
      var hole = holeAt(w)
      if (!hole || w.screen !== "editor") return
      w.editor.cursorC = clamp(w.editor.cursorC + dc, 0, hole.cols - 1)
      w.editor.cursorR = clamp(w.editor.cursorR + dr, 0, hole.rows - 1)
      bump(w)
    }

    function editorPaint(w) {
      var hole = holeAt(w)
      if (!hole || w.screen !== "editor") return
      pushUndo(w)
      paintCell(hole, w.editor.cursorC, w.editor.cursorR, w.editor.tool)
      w.editor.dirty = true
      bump(w)
    }

    function editorHeight(w, dir) {
      var hole = holeAt(w)
      if (!hole || w.screen !== "editor") return
      pushUndo(w)
      paintCell(hole, w.editor.cursorC, w.editor.cursorR, dir < 0 ? "lower" : "raise")
      w.editor.dirty = true
      bump(w)
    }

    function editorPointer(w, c, r, start) {
      var hole = holeAt(w)
      if (!hole || w.screen !== "editor") return
      if (c < 0 || r < 0 || c >= hole.cols || r >= hole.rows) return
      w.editor.cursorC = c
      w.editor.cursorR = r
      if (w.editor.tool === "pan") return
      if (start) w.editor.stroking = true
      pushUndo(w)
      paintCell(hole, c, r, w.editor.tool)
      w.editor.dirty = true
      bump(w)
    }

    function editorPointerUp(w) { w.editor.stroking = false }

    function undoEdit(w) {
      var hole = holeAt(w)
      if (!hole || !w.course || !w.editor.undo.length) return
      var prev = w.editor.undo.pop()
      w.editor.redo.push(C.cloneHole(hole))
      w.course.holes[w.holeIndex] = prev
      w.editor.dirty = true
      bump(w)
    }

    function redoEdit(w) {
      var hole = holeAt(w)
      if (!hole || !w.course || !w.editor.redo.length) return
      var next = w.editor.redo.pop()
      w.editor.undo.push(C.cloneHole(hole))
      w.course.holes[w.holeIndex] = next
      w.editor.dirty = true
      bump(w)
    }

    function cleanLabel(raw, cap, code) {
      if (typeof raw !== "string") return { ok: false }
      if (raw.length > 256) return { ok: false }
      for (var i = 0; i < raw.length; i++) {
        var ch = raw.charCodeAt(i)
        if (ch < 32 || ch === 127 || raw.charAt(i) === "/") return { ok: false, error: C.ERRORS[code] }
      }
      var trimmed = raw.trim()
      if (!trimmed) return { ok: false, error: C.ERRORS[code] }
      if (trimmed.length > cap) trimmed = trimmed.slice(0, cap)
      return { ok: true, value: trimmed }
    }

    function setCourseName(w, name) {
      if (!w.course) return false
      var got = cleanLabel(name, C.COURSE_NAME, "cname")
      if (!got.ok) {
        if (got.error) w.status = got.error
        bump(w)
        return false
      }
      w.course.name = got.value
      w.editor.dirty = true
      bump(w)
      return true
    }

    function setHoleName(w, name) {
      var hole = holeAt(w)
      if (!hole) return false
      var got = cleanLabel(name, C.HOLE_NAME, "hname")
      if (!got.ok) {
        if (got.error) w.status = got.error
        bump(w)
        return false
      }
      hole.name = got.value
      w.editor.dirty = true
      bump(w)
      return true
    }

    function setAuthor(w, name) {
      if (!w.course) return false
      var got = cleanLabel(name, C.AUTHOR_NAME, "author")
      if (!got.ok) {
        if (got.error) w.status = got.error
        bump(w)
        return false
      }
      w.course.author = got.value
      w.editor.dirty = true
      bump(w)
      return true
    }

    function setPar(w, par) {
      var hole = holeAt(w)
      if (!hole) return
      hole.par = clamp(Math.round(par), 1, 8)
      w.editor.dirty = true
      bump(w)
    }

    function toggleMute(w) {
      w.settings.muted = !w.settings.muted
      markSave(w)
      bump(w)
    }

    function toggleShake(w) {
      w.settings.shake = !w.settings.shake
      markSave(w)
      bump(w)
    }

    function toggleWeather(w) {
      w.settings.weather = w.settings.weather === false
      if (w.course && w.screen === "play") {
        w.weather = weatherFor(w)
        w.penguins = []
      }
      markSave(w)
      bump(w)
    }

    function toggleAnimations(w) {
      w.settings.animations = w.settings.animations === false
      if (!motionOn(w)) {
        w.transition = null
        w.intro = null
      }
      markSave(w)
      bump(w)
    }

    function toggleLauncher(w) {
      w.settings.launcher = w.settings.launcher !== true
      w.launcherRequest = w.settings.launcher ? "on" : "off"
      markSave(w)
      bump(w)
    }

    function takeLauncherRequest(w) {
      var name = w.launcherRequest || ""
      w.launcherRequest = ""
      return name
    }

    function unsavedEditor(w) {
      if (!w || w.screen !== "editor" || !w.course) return false
      if (w.editor && w.editor.dirty) return true
      return customIndex(w, w.course.id) < 0
    }

    function commitImport(w, course) {
      if (!course) return false
      if (w.customs.length >= MAX_COURSES) {
        w.importError = "Course list is full."
        w.pendingImport = null
        bump(w)
        return false
      }
      course.id = freshId(w)
      course.author = course.author || "Player"
      w.customs.push(course)
      w.pendingImport = null
      w.importError = ""
      w.overlay = ""
      w.status = "Imported a course."
      // An open unsaved course stays in the editor and is not written.
      if (w.screen !== "editor") w.screen = "picker"
      markSave(w)
      sfx(w, "tick")
      bump(w)
      return true
    }

    function importText(w, text) {
      var parsed = C.parse(text)
      if (!parsed.ok) {
        w.importError = parsed.error
        bump(w)
        return false
      }
      if (w.customs.length >= MAX_COURSES) {
        w.importError = "Course list is full."
        bump(w)
        return false
      }
      if (unsavedEditor(w)) {
        w.pendingImport = parsed.course
        w.importError = ""
        w.overlay = "import-ask"
        bump(w)
        return true
      }
      return commitImport(w, parsed.course)
    }

    function confirmImport(w) {
      var course = w.pendingImport
      w.pendingImport = null
      if (!course) {
        w.overlay = "import"
        bump(w)
        return false
      }
      return commitImport(w, course)
    }

    function cancelImport(w) {
      w.pendingImport = null
      w.overlay = "import"
      bump(w)
      return true
    }

    function forgetCustom(w, id) {
      var i = customIndex(w, id)
      if (i < 0) return
      w.customs.splice(i, 1)
      w.deletedIds.push(id)
      if (w.course && w.course.id === id) {
        w.course = null
        w.screen = "picker"
      }
      w.confirmDelete = ""
      markSave(w)
      bump(w)
    }

    function requestSurface(w, name) {
      w.surfaceRequest = name
      bump(w)
    }

    function takeSurfaceRequest(w) {
      var name = w.surfaceRequest
      w.surfaceRequest = ""
      return name
    }

    function takeSave(w) {
      if (!w.savePending && !w.deletedIds.length) return null
      w.savePending = false
      var deleted = w.deletedIds.slice()
      w.deletedIds = []
      return {
        settings: {
          version: 1,
          muted: !!w.settings.muted,
          shake: w.settings.shake !== false,
          launcher: w.settings.launcher === true,
          weather: w.settings.weather !== false,
          animations: w.settings.animations !== false,
          lastCourse: w.settings.lastCourse || ""
        },
        best: { version: 2, best: w.best },
        customs: w.customs.map(function (c) { return C.cloneCourse(c) }),
        deleted: deleted
      }
    }

    function courseList(w) {
      var builtins = Courses.builtins()
      var out = []
      for (var i = 0; i < builtins.length; i++) {
        var b = builtins[i]
        var par = 0
        for (var h = 0; h < b.holes.length; h++) par += b.holes[h].par
        var best = w.best[b.id]
        out.push({
          id: b.id, name: b.name, author: b.author, holes: b.holes.length,
          par: par, custom: false, best: best && best.total != null ? best.total : null
        })
      }
      for (var c = 0; c < w.customs.length; c++) {
        var course = w.customs[c]
        var p2 = 0
        for (var k = 0; k < course.holes.length; k++) p2 += course.holes[k].par
        var best2 = w.best[course.id]
        out.push({
          id: course.id, name: course.name, author: course.author, holes: course.holes.length,
          par: p2, custom: true, best: best2 && best2.total != null ? best2.total : null
        })
      }
      return out
    }

    function summary(w) {
      var hole = holeAt(w)
      var pars = []
      var names = []
      var totalPar = 0
      if (w.course) {
        for (var i = 0; i < w.course.holes.length; i++) {
          pars.push(w.course.holes[i].par)
          names.push(w.course.holes[i].name)
          totalPar += w.course.holes[i].par
        }
      }
      var cardRows = []
      var cardScored = 0
      var cardPar = 0
      var cardFull = 0
      var cardCount = 0
      if (w.course && w.course.holes) {
        for (var ci = 0; ci < w.course.holes.length; ci++) {
          var ch = w.course.holes[ci]
          cardFull += ch.par
          var got = w.scores[ci]
          var have = typeof got === "number"
          if (have) {
            cardScored += got
            cardPar += ch.par
            cardCount++
          }
          var rel = have ? R.relLabel(got, ch.par) : ""
          var freshHole = !!(w.marks && w.marks.holes && w.marks.holes[ch.id])
          cardRows.push({
            left: (ci + 1) + "  " + ch.name + "  " + (have ? got : "-") + "  par " + ch.par,
            rel: rel,
            fresh: freshHole
          })
        }
      }
      var cardDone = w.course && w.course.holes && cardCount === w.course.holes.length && cardCount > 0
      var cardRel = cardCount ? R.relLabel(cardScored, cardDone ? cardFull : cardPar) : ""
      var cardTotal = cardCount ? ("Total  " + cardScored + "  par " + (cardDone ? cardFull : cardPar)) : ""
      var noteCourse = ""
      if (w.overlay === "record" || w.overlay === "practice") {
        var noted = findCourse(w, w.overlay === "record" ? w.recordsId : w.practiceCourse)
        noteCourse = noted ? noted.name : ""
      }
      var cheerBits = []
      var srcBits = (!w.reduceMotion && w.cheer && w.cheer.t > 0) ? (w.cheerBits || []) : []
      for (var cb = 0; cb < srcBits.length; cb++) {
        var bit = srcBits[cb]
        if (bit.life > 0) cheerBits.push({ x: bit.x, y: bit.y, life: bit.life, ink: bit.ink })
      }
      var liveWind = shownWind(w)
      var wtype = w.weather && w.weather.type ? w.weather.type : "clear"
      var wlabel = ""
      if (wtype === "rain") wlabel = "Rain"
      else if (wtype === "storm") wlabel = "Storm"
      else if (wtype === "gusty") wlabel = "Gusty"
      else if (wtype === "fog") wlabel = "Fog"
      else if (wtype === "penguins") wlabel = "Raining penguins"
      var done = 0
      for (var s = 0; s < w.scores.length; s++) done += w.scores[s] || 0
      var live = w.sim.strokes > 0 && w.screen === "play"
      var roundStrokes = done + (live ? w.sim.strokes : 0)
      var donePar = 0
      for (var p = 0; p < w.holeIndex && p < pars.length; p++) donePar += pars[p]
      var roundPar = donePar + (live && hole ? hole.par : 0)
      return {
        screen: w.screen,
        overlay: w.overlay,
        courseName: w.course ? w.course.name : "",
        courseId: w.course ? w.course.id : "",
        author: w.course ? w.course.author : "",
        holeIndex: w.holeIndex,
        holeCount: w.course ? w.course.holes.length : 0,
        holeName: hole ? hole.name : "",
        par: hole ? hole.par : 3,
        strokes: w.sim.strokes,
        scores: w.scores.slice(),
        pars: pars,
        names: names,
        windMph: liveWind.mph,
        windAngle: liveWind.angle,
        windText: R.windText(liveWind.angle, liveWind.mph),
        weather: wtype,
        weatherLabel: wlabel,
        weatherOn: w.settings.weather !== false,
        animations: !w.settings || w.settings.animations !== false,
        weatherPhase: (w.weather && typeof w.weather.phase === "number") ? w.weather.phase : 0,
        weatherSeed: (w.weather && typeof w.weather.seed === "number") ? w.weather.seed : 0,
        simTime: w.simTime || 0,
        terrain: w.terrain,
        phase: w.sim.phase,
        lie: w.lastLie,
        message: w.messageT > 0 ? w.message : "",
        holeWord: w.holeWord,
        playtest: w.returnToEditor,
        muted: w.settings.muted,
        shake: w.settings.shake,
        launcher: w.settings.launcher === true,
        tool: w.editor.tool,
        canUndo: w.editor.undo.length > 0,
        canRedo: w.editor.redo.length > 0,
        roundStrokes: roundStrokes,
        roundPar: roundPar,
        roundRel: (live || w.scores.length) ? R.relLabel(roundStrokes, roundPar || 1) : "E",
        totalPar: totalPar,
        status: w.status,
        practice: !!w.practice,
        cheer: w.cheer && w.cheer.t > 0 ? w.cheer.text : "",
        cheerBits: cheerBits,
        cardRows: cardRows,
        cardTotal: cardTotal,
        cardRel: cardRel,
        cardFresh: !!(w.marks && w.marks.total),
        menuNote: noteCourse,
        aimPower: w.aim.power,
        aimAngle: w.aim.angle,
        importError: w.importError,
        custom: !!(w.course && String(w.course.id).indexOf("builtin-") !== 0)
      }
    }

    return {
      TOOLS: TOOLS,
      MAX_COURSES: MAX_COURSES,
      create: create,
      applySettings: applySettings,
      applyBest: applyBest,
      applyCustoms: applyCustoms,
      tick: tick,
      skipIntro: skipIntro,
      startCourse: startCourse,
      startId: startId,
      placeBall: placeBall,
      shoot: shoot,
      aimFromDrag: aimFromDrag,
      nudgeAim: nudgeAim,
      nudgePower: nudgePower,
      setCharging: setCharging,
      restartHole: restartHole,
      advance: advance,
      openPractice: openPractice,
      startPractice: startPractice,
      leavePractice: leavePractice,
      practiceHoles: practiceHoles,
      openRecords: openRecords,
      showRecord: showRecord,
      backRecords: backRecords,
      recordCourses: recordCourses,
      recordHoles: recordHoles,
      pickup: pickup,
      toggleTerrain: toggleTerrain,
      panInspect: panInspect,
      zoomInspect: zoomInspect,
      setOverlay: setOverlay,
      closeOverlay: closeOverlay,
      quitRound: quitRound,
      openEditorNew: openEditorNew,
      editCopy: editCopy,
      playtest: playtest,
      leaveEditor: leaveEditor,
      selectHole: selectHole,
      addHole: addHole,
      duplicateHole: duplicateHole,
      deleteHole: deleteHole,
      resizeCurrent: resizeCurrent,
      setTool: setTool,
      cycleTool: cycleTool,
      editorMove: editorMove,
      editorPaint: editorPaint,
      editorHeight: editorHeight,
      editorPointer: editorPointer,
      editorPointerUp: editorPointerUp,
      undoEdit: undoEdit,
      redoEdit: redoEdit,
      setCourseName: setCourseName,
      setHoleName: setHoleName,
      setAuthor: setAuthor,
      setPar: setPar,
      toggleMute: toggleMute,
      toggleShake: toggleShake,
      toggleWeather: toggleWeather,
      toggleAnimations: toggleAnimations,
      toggleLauncher: toggleLauncher,
      takeLauncherRequest: takeLauncherRequest,
      importText: importText,
      confirmImport: confirmImport,
      cancelImport: cancelImport,
      forgetCustom: forgetCustom,
      remember: remember,
      requestSurface: requestSurface,
      takeSurfaceRequest: takeSurfaceRequest,
      takeSave: takeSave,
      courseList: courseList,
      summary: summary,
      holeAt: holeAt
    }
  }

  return { bind: bind }
})()
if (typeof module !== "undefined") module.exports = OmaSession
