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
        settings: { muted: true, shake: true, launcher: false, weather: true, lastCourse: "builtin-hyprlinks" },
        sim: { ball: { x: 1, y: 1, vx: 0, vy: 0, spin: 0 }, phase: "aim", strokes: 0, hazardKind: "", trail: [] },
        wind: { angle: 0, mph: 0 },
        weather: { type: "clear", kind: "clear", bad: false, penguins: false, seed: 0, phase: 0 },
        simTime: 0,
        penguins: [],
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
      if (typeof raw.lastCourse === "string" && raw.lastCourse.length <= 64 && raw.lastCourse.indexOf("/") < 0)
        w.settings.lastCourse = raw.lastCourse
    }

    function applyBest(w, raw) {
      if (!raw || raw.version !== 1 || !raw.best || typeof raw.best !== "object") return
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

    function windFor(w, hole) {
      var seed = E.holeWindSeed(w.course.id, w.holeIndex, w.roundSeed)
      return E.seededWind(hole, !!w.course.windForward, seed)
    }

    function weatherFor(w) {
      if (!w.settings || w.settings.weather === false || !w.course)
        return { type: "clear", kind: "clear", bad: false, penguins: false, seed: 0, phase: 0 }
      return E.rollHoleWeather(w.course.id, w.holeIndex, w.roundSeed)
    }

    function shownWind(w) {
      var type = w.weather && w.weather.type
      if (type === "storm" || type === "gusty") return E.liveWind(w.wind, w.weather, w.simTime || 0)
      return w.wind
    }

    function spawnPenguins(w, hole) {
      var n = 3
      var rng = E.mulberry32((w.weather && w.weather.seed) || 1)
      var cols = hole.cols || 8
      var list = []
      for (var i = 0; i < n; i++) {
        list.push({
          x: rng() * cols,
          y: -0.6 - rng() * 5,
          vx: (rng() - 0.5) * 0.35,
          vy: 1.5 + rng() * 1.3,
          rot: rng() * Math.PI * 2,
          vr: (rng() - 0.5) * 2.6,
          state: "fall",
          land: rng() < 0.45,
          walk: rng() < 0.5 ? -1 : 1
        })
      }
      w.penguins = list
    }

    function tickPenguins(w, hole, dt) {
      if (!w.weather || w.weather.type !== "penguins" || !hole) {
        if (w.penguins && w.penguins.length) w.penguins = []
        return
      }
      if (w.overlay || w.screen !== "play") return
      if (!w.penguins || !w.penguins.length) spawnPenguins(w, hole)
      var cols = hole.cols
      var rows = hole.rows
      var list = w.penguins
      for (var i = 0; i < list.length; i++) {
        var p = list[i]
        if (p.state === "walk") {
          p.x += p.walk * 1.15 * dt
          p.rot = Math.sin((w.simTime || 0) * 9 + i) * 0.18
          p.y = rows - 0.62
          if (p.x < -1.2 || p.x > cols + 1.2) {
            p.state = "fall"
            p.x = (Math.abs(p.x) * 1.7 + i) % cols
            p.y = -1.2
            p.vy = 1.5 + (i % 3) * 0.4
            p.rot = i
          }
        } else {
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.rot += p.vr * dt
          if (p.land && p.y >= rows - 0.55) {
            p.state = "walk"
            p.y = rows - 0.62
            p.rot = 0
          } else if (p.y > rows + 1.4) {
            p.x = (p.x + cols * 0.37 + i) % cols
            if (p.x < 0) p.x += cols
            p.y = -1.1 - (i % 2)
            p.vy = 1.4 + (i % 4) * 0.25
          }
        }
      }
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
      var ang = Math.atan2(hole.cup.y - spot.y, hole.cup.x - spot.x)
      w.aim = { active: false, angle: ang, power: 0, charging: false }
      w.sinkT = 0
      w.hazardT = 0
      w.rollSteps = 0
      w.acc = 0
      w.holeShown = false
      w.holeWord = ""
      w.message = ""
      w.messageT = 0
      w.preview = []
      w.previewEnd = ""
      w.terrain = false
      w.lastLie = R.lieName(E.surfaceAt(hole, spot.x, spot.y))
      w.inspect = { x: hole.cols / 2, y: hole.rows / 2, zoom: 1 }
      bump(w)
    }

    function beginCourse(w, course, editorReturn, seed) {
      w.course = C.cloneCourse(course)
      w.holeIndex = 0
      w.scores = []
      w.returnToEditor = !!editorReturn
      w.overlay = ""
      w.screen = "play"
      w.confirmDelete = ""
      w.roundSeed = (seed >>> 0) || 1
      w.settings.lastCourse = w.course.id
      markSave(w)
      placeBall(w, false)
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
      var dt = frameDt > 0 && frameDt < 0.25 ? frameDt : STEP
      if (w.swingT > 0) w.swingT = Math.max(0, w.swingT - dt)
      if (w.messageT > 0) w.messageT = Math.max(0, w.messageT - dt)
      if (w.trauma > 0) w.trauma = Math.max(0, w.trauma - dt * 1.4)
      if (w.aim.charging && w.screen === "play" && w.sim.phase === "aim" && !w.overlay && !w.terrain) {
        w.aim.power = clamp(w.aim.power + dt * 0.72, 0, 1)
        w.aim.active = w.aim.power > 0.03
      }
      var hole = holeAt(w)
      if (w.screen === "play" && !w.overlay && hole && w.sim.phase !== "rolling")
        w.simTime = (w.simTime || 0) + dt
      if (w.screen === "play" && !w.overlay && hole && w.sim.phase === "rolling") {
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
          bump(w)
        }
      }
      if (w.screen === "play" && hole && w.sim.phase === "aim" && w.aim.active && !w.terrain && !w.overlay && w.aim.power > 0.03) {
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
      if (w.screen !== "play" || w.sim.phase !== "aim" || w.overlay || w.terrain) return
      w.aim.angle += delta
      w.aim.active = w.aim.power > 0.03
      bump(w)
    }

    function nudgePower(w, delta) {
      if (w.screen !== "play" || w.sim.phase !== "aim" || w.overlay || w.terrain) return
      w.aim.power = clamp(w.aim.power + delta, 0, 1)
      w.aim.active = w.aim.power > 0.03
      bump(w)
    }

    function setCharging(w, on) {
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
      if (w.screen !== "play") return
      w.overlay = ""
      placeBall(w, true)
    }

    function recordHoleBest(w, hole, strokes) {
      var id = w.course.id
      if (!w.best[id]) w.best[id] = { total: null, holes: {} }
      var prev = w.best[id].holes[hole.id]
      if (prev == null || strokes < prev) w.best[id].holes[hole.id] = strokes
    }

    function advance(w) {
      var hole = holeAt(w)
      var course = w.course
      if (!hole || !course || w.screen !== "play") return
      if (w.sim.phase !== "sunk" && w.overlay !== "hole") return
      w.scores[w.holeIndex] = w.sim.strokes
      recordHoleBest(w, hole, w.sim.strokes)
      markSave(w)
      if (w.returnToEditor) {
        w.overlay = ""
        w.screen = "editor"
        w.returnToEditor = false
        bump(w)
        return
      }
      if (w.holeIndex + 1 >= course.holes.length) {
        var total = 0
        for (var i = 0; i < w.scores.length; i++) total += w.scores[i] || 0
        var row = w.best[course.id] || { total: null, holes: {} }
        if (row.total == null || total < row.total) row.total = total
        w.best[course.id] = row
        w.overlay = "card"
        bump(w)
        return
      }
      w.holeIndex += 1
      w.overlay = ""
      placeBall(w, false)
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

    function setOverlay(w, name) {
      w.overlay = name || ""
      bump(w)
    }

    function closeOverlay(w) {
      if (!w.overlay) return false
      w.overlay = ""
      bump(w)
      return true
    }

    function quitRound(w) {
      w.overlay = ""
      w.screen = w.returnToEditor ? "editor" : "picker"
      w.returnToEditor = false
      w.aim.active = false
      w.aim.charging = false
      bump(w)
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
          lastCourse: w.settings.lastCourse || ""
        },
        best: { version: 1, best: w.best },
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
