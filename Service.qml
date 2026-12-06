import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons as Commons
import "js/Engine.js" as Engine
import "js/Course.js" as Course
import "js/Rules.js" as Rules
import "js/Courses.js" as Courses
import "js/Session.js" as Session
import "js/Motion.js" as Motion
import "js/Intro.js" as Intro

// One keep-loaded world shared by the bar, the window, and full screen.
Item {
  id: root

  property var shell: null
  property var manifest: null

  property var world: null
  property var api: null
  property string surface: ""
  property var panelOwner: null
  property var overlayOwner: null
  property var inboxNames: []
  readonly property var colors: theme.colors
  readonly property string fontFamily: Commons.Style.fontFamily
  readonly property bool reduceMotion: Commons.Style.reduceMotion
  readonly property color windowColor: colors && colors.void ? colors.void : Commons.Color.background

  property var inboxRows: []
  property bool bootDone: false
  property bool settingsBlocked: false
  property bool scoresBlocked: false
  property bool coursesBlocked: false
  property int bootLeft: 0
  property var bootCourses: []
  property var courseDigest: ({})
  property int saveJobs: 0
  property double saveNotBefore: 0

  property bool busy: false
  property string jobKind: ""
  property string jobArg: ""
  property string jobBody: ""
  property string jobCourseId: ""
  property bool jobWrite: false
  property string outBuf: ""
  property int outUnits: 0
  property bool outOverflow: false
  property string errBuf: ""
  property int errUnits: 0
  property bool flightAbort: false
  property bool cancelEarly: false
  property int flight: 0
  property int closedFlight: -1
  property int failFlight: -1
  property bool themePending: false
  property bool themeAgain: false
  property int themeApplied: 0
  property bool soundAvailable: false
  property bool soundArmed: false
  property bool soundGaveUp: false
  property string soundBackend: ""
  readonly property string soundMissingNote: "Sound unavailable (no QtMultimedia, pw-play or paplay)"
  property string soundNote: ""
  // Real properties. QML objects reject ad-hoc fields, and jobs() used to throw.
  property var jobQueue: []
  property var panelClaims: []
  property var overlayClaims: []

  function jobs() {
    return root.jobQueue
  }

  function listOf(value) {
    var out = []
    var src = value || []
    for (var i = 0; i < src.length; i++) out.push(src[i])
    return out
  }

  function hasClaim(list, item) {
    var rows = list || []
    for (var i = 0; i < rows.length; i++) if (rows[i] === item) return true
    return false
  }

  function dropClaim(list, item) {
    var rows = list || []
    var out = []
    for (var i = 0; i < rows.length; i++) if (rows[i] !== item) out.push(rows[i])
    return out
  }

  function helperPath() {
    var url = Qt.resolvedUrl("helpers/state.py").toString()
    if (url.indexOf("file://") === 0) url = url.substring(7)
    try { url = decodeURIComponent(url) } catch (err) {}
    return url
  }

  function releaseClaim(kind, item) {
    if (kind === "panel") {
      if (panelOwner === item) panelOwner = null
      panelClaims = dropClaim(panelClaims, item)
    } else if (kind === "overlay") {
      if (overlayOwner === item) overlayOwner = null
      overlayClaims = dropClaim(overlayClaims, item)
    }
  }

  function releasePanel(item) { releaseClaim("panel", item) }
  function releaseOverlay(item) { releaseClaim("overlay", item) }

  // QML items do not expose QObject.destroyed. The bar and the overlay call
  // release on their own destruction. A host that does expose the signal is
  // hooked here as well.
  function watchGone(item, kind) {
    var sig = item && item.destroyed
    if (!sig || !sig.connect) return
    sig.connect(function() { root.releaseClaim(kind, item) })
  }

  function claimPanel(barItem) {
    if (!barItem) return false
    if (panelOwner && panelOwner !== barItem) return false
    panelOwner = barItem
    if (!hasClaim(panelClaims, barItem)) {
      var next = listOf(panelClaims)
      next.push(barItem)
      panelClaims = next
      watchGone(barItem, "panel")
    }
    return true
  }

  function claimOverlay(item) {
    if (!item) return false
    if (overlayOwner && overlayOwner !== item) return false
    overlayOwner = item
    if (!hasClaim(overlayClaims, item)) {
      var next = listOf(overlayClaims)
      next.push(item)
      overlayClaims = next
      watchGone(item, "overlay")
    }
    return true
  }

  function publishInbox() {
    var rows = inboxRows || []
    var out = []
    for (var i = 0; i < rows.length && i < 50; i++) {
      var name = rows[i] && rows[i].name
      if (inboxOk(name))
        out.push(name)
    }
    inboxNames = out
  }

  function soundImportPaths() {
    var extra = Quickshell.env("QML2_IMPORT_PATH") || Quickshell.env("QML_IMPORT_PATH") || ""
    var bits = String(extra).split(":")
    var paths = []
    for (var i = 0; i < bits.length; i++) {
      var base = bits[i]
      if (!base) continue
      while (base.length > 1 && base.charAt(base.length - 1) === "/")
        base = base.substring(0, base.length - 1)
      if (base.indexOf("\n") >= 0 || base.indexOf("\r") >= 0) continue
      paths.push(base + "/QtMultimedia/qmldir")
    }
    paths.push("/usr/lib/qt6/qml/QtMultimedia/qmldir")
    paths.push("/usr/lib64/qt6/qml/QtMultimedia/qmldir")
    return paths
  }

  // blockAllReads makes text() wait for each new path. A missing module
  // never loads Sfx.qml, so the shell log stays quiet. The same probe decides
  // whether SfxProc may use pw-play or paplay.
  function readQmldir(path) {
    mmProbe.path = path
    var text = ""
    try { text = String(mmProbe.text() || "") } catch (err) { text = "" }
    if (text.length > 8000) text = text.substring(0, 8000)
    return text
  }

  function armSound() {
    if (soundArmed || soundGaveUp || soundAvailable) return
    var paths = soundImportPaths()
    var found = false
    for (var i = 0; i < paths.length; i++) {
      if (readQmldir(paths[i]).indexOf("module QtMultimedia") !== -1) {
        found = true
        break
      }
    }
    mmProbe.path = ""
    soundArmed = true
    if (found) {
      soundBackend = "qt"
      sfxLoad.setSource(Qt.resolvedUrl("Sfx.qml"))
      return
    }
    soundBackend = "proc"
    sfxLoad.setSource(Qt.resolvedUrl("SfxProc.qml"))
  }

  function noteSoundStatus() {
    if (soundGaveUp) return
    if (sfxLoad.status === Loader.Loading || sfxLoad.status === Loader.Null) return
    var item = sfxLoad.item
    if (sfxLoad.status === Loader.Ready && soundBackend === "proc") {
      if (item && world) item.world = world
      if (item && item.probePlayer && !item.ready) item.probePlayer()
      var ok = !!(item && item.ready)
      soundAvailable = ok
      soundNote = ok ? "" : soundMissingNote
      if (!ok) soundGaveUp = true
      return
    }
    if (sfxLoad.status === Loader.Ready) {
      soundAvailable = item !== null
      soundNote = ""
      if (!soundAvailable) {
        soundBackend = "proc"
        sfxLoad.setSource(Qt.resolvedUrl("SfxProc.qml"))
      }
      return
    }
    if (sfxLoad.status === Loader.Error) {
      if (soundBackend === "qt") {
        soundBackend = "proc"
        sfxLoad.setSource(Qt.resolvedUrl("SfxProc.qml"))
        return
      }
      soundGaveUp = true
      soundAvailable = false
      soundNote = soundMissingNote
    }
  }

  function hush() {
    var item = null
    try { item = sfxLoad.item } catch (err) { item = null }
    if (item && item.silence) {
      try { item.silence() } catch (err2) {}
    }
  }

  function drainSfx() {
    if (!world) return
    var item = sfxLoad.item
    if (item && soundBackend === "proc" && world && item.world !== world) item.world = world
    var muted = !!(world.settings && world.settings.muted)
    if (muted) hush()
    if (!world.sfx || !world.sfx.length) return
    var names = world.sfx.splice(0, 8)
    if (!soundAvailable || muted) return
    if (!item || !item.play) return
    for (var i = 0; i < names.length; i++) {
      try { item.play(names[i]) } catch (err) {}
    }
  }

  function applyEditorFlag() {
    if (!world) return
    var on = surface === "window" || surface === "fullscreen"
    if (world.allowEditor !== on) {
      world.allowEditor = on
      world.revision = (world.revision || 0) + 1
    }
  }

  function syncWindow() {
    var show = surface === "window"
    if (window.visible !== show) window.visible = show
    if (show) Qt.callLater(function() { window.armGame() })
  }

  function showSurface(name) {
    if (name !== "panel" && name !== "window" && name !== "fullscreen") return ""
    surface = name
    applyEditorFlag()
    syncWindow()
    return name
  }

  function openPanel() { return showSurface("panel") }
  function openWindow() { return showSurface("window") }
  function openFullscreen() { return showSurface("fullscreen") }

  function close() {
    hush()
    surface = ""
    applyEditorFlag()
    syncWindow()
    return "closed"
  }

  function noteDigest(id, json) {
    var next = {}
    var cur = courseDigest || {}
    for (var key in cur) next[key] = cur[key]
    next[id] = json
    courseDigest = next
  }

  function dropDigest(id) {
    var next = {}
    var cur = courseDigest || {}
    for (var key in cur) if (key !== id) next[key] = cur[key]
    courseDigest = next
  }

  function canonical(course) {
    try { return Course.OmaCourse.courseToJson(course) } catch (err) { return "" }
  }

  function idOk(id) { return /^[a-z0-9]{12}$/.test(String(id || "")) }

  function smallOk(name) { return name === "settings" || name === "scores" || name === "index" }

  function inboxOk(name) { return /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.json$/.test(String(name || "")) }

  function enqueue(job) {
    var op = job && job.op
    if (op !== "read" && op !== "write" && op !== "read-course" && op !== "write-course"
        && op !== "delete-course" && op !== "list-courses" && op !== "list-inbox"
        && op !== "read-inbox" && op !== "write-export" && op !== "read-theme"
        && op !== "paste" && op !== "copy"
        && op !== "launcher-on" && op !== "launcher-off" && op !== "launcher-remove") return
    var queued = listOf(jobQueue)
    queued.push(job)
    jobQueue = queued
    pump()
  }

  function pump() {
    if (busy) return
    var queued = listOf(jobQueue)
    if (queued.length === 0) return
    var job = queued[0]
    var rest = []
    for (var i = 1; i < queued.length; i++) rest.push(queued[i])
    jobQueue = rest
    busy = true
    jobKind = job.kind || job.op
    jobArg = job.arg ? String(job.arg) : ""
    jobBody = typeof job.body === "string" ? job.body : ""
    jobCourseId = job.courseId ? String(job.courseId) : ""
    jobWrite = typeof job.body === "string"
    outBuf = ""
    outUnits = 0
    outOverflow = false
    errBuf = ""
    errUnits = 0
    flightAbort = false
    cancelEarly = false
    flight = flight + 1
    var cmd = ["/usr/bin/python3", "-I", "-S", helperPath(), job.op]
    if (job.arg) cmd.push(String(job.arg))
    proc.stdinEnabled = jobWrite
    proc.command = cmd
    proc.running = true
    deadline.interval = job.op === "paste" ? 12000 : 8000
    deadline.restart()
  }

  function pidOf() {
    var pid = Number(proc.processId)
    return pid > 1 ? pid : 0
  }

  function stopFlight() {
    flightAbort = true
    var pid = pidOf()
    if (!pid) {
      cancelEarly = true
      return
    }
    proc.signal(15)
    grace.restart()
  }

  function pushOut(chunk) {
    if (!chunk || outOverflow || flightAbort) return
    var bytes = chunk.length
    outUnits += bytes
    if (outUnits > 262144) {
      outOverflow = true
      outBuf = ""
      flightAbort = true
      if (proc.running) proc.signal(15)
      grace.restart()
      return
    }
    outBuf += chunk
  }

  function pushErr(chunk) {
    if (!chunk) return
    errUnits += chunk.length
    if (errUnits > 4096) {
      if (proc.running) proc.signal(15)
      grace.restart()
      return
    }
    if (errBuf.length < 180) errBuf += chunk
  }

  function fixedReadFault() {
    var token = errBuf || ""
    if (token.indexOf("OVERSIZE") >= 0) return "Course is too large."
    if (token.indexOf("EMPTY") >= 0) return "Empty course."
    return "Could not read that course."
  }

  function bumpStatus(text) {
    if (!world) return
    world.status = text
    world.revision = (world.revision || 0) + 1
  }

  function finishBootCourses() {
    if (!api || !world) return
    if (!coursesBlocked) api.applyCustoms(world, bootCourses || [])
    var list = world.customs || []
    for (var i = 0; i < list.length; i++) {
      var json = canonical(list[i])
      if (json && list[i].id) noteDigest(list[i].id, json)
    }
    bootDone = true
    world.loaded = true
    world.revision = (world.revision || 0) + 1
  }

  function applyJob(kind, code, text) {
    if (kind === "boot-settings") {
      if (code !== 0) { settingsBlocked = true; return }
      if (!text) return
      try {
        var settings = JSON.parse(text)
        if (api && world) api.applySettings(world, settings)
        // Recreate our launcher file only when the saved setting is on.
        // Off leaves any desktop file alone until the user turns it off.
        if (world && world.settings && world.settings.launcher === true)
          enqueue({ op: "launcher-on", kind: "launcher" })
      } catch (err) { settingsBlocked = true }
      return
    }
    if (kind === "boot-scores") {
      if (code !== 0) { scoresBlocked = true; return }
      if (!text) return
      try {
        var scores = JSON.parse(text)
        if (api && world) api.applyBest(world, scores)
      } catch (err2) { scoresBlocked = true }
      return
    }
    if (kind === "boot-list") {
      bootCourses = []
      if (code !== 0 || outOverflow) {
        coursesBlocked = true
        finishBootCourses()
        return
      }
      var rows = []
      try { rows = JSON.parse(text || "[]") } catch (err3) { rows = null }
      if (!rows || !rows.length) {
        finishBootCourses()
        return
      }
      var pending = 0
      for (var i = 0; i < rows.length && i < 100; i++) {
        var name = rows[i] && rows[i].name
        if (typeof name !== "string" || name.length < 6) continue
        var id = name.slice(0, -5)
        if (!idOk(id)) continue
        pending++
        enqueue({ op: "read-course", arg: id, kind: "boot-course", courseId: id })
      }
      bootLeft = pending
      if (!pending) finishBootCourses()
      return
    }
    if (kind === "boot-course") {
      if (code === 0 && text && !outOverflow) {
        var parsed = Course.OmaCourse.parse(text)
        if (parsed && parsed.ok && parsed.course) {
          parsed.course.id = jobCourseId
          bootCourses.push(parsed.course)
        }
      }
      bootLeft = Math.max(0, bootLeft - 1)
      if (bootLeft === 0) finishBootCourses()
      return
    }
    if (kind === "theme") {
      var again = themeAgain
      themePending = false
      themeAgain = false
      themeApplied = themeApplied + 1
      // A failed read keeps the roles already on screen. "{}" is a real answer.
      if (code === 0 && text && !flightAbort)
        theme.applyFile(text)
      if (again) readTheme()
      return
    }
    if (kind === "paste") {
      if (!api || !world) return
      if (code !== 0 || flightAbort || outOverflow || !text) {
        world.importError = fixedReadFault()
        world.revision = (world.revision || 0) + 1
        return
      }
      api.importText(world, text)
      return
    }
    if (kind === "inbox") {
      var list = []
      if (code === 0 && text) {
        try { list = JSON.parse(text) } catch (err5) { list = [] }
      }
      inboxRows = list && list.length ? list : []
      publishInbox()
      return
    }
    if (kind === "inbox-read") {
      if (!api || !world) return
      if (code !== 0 || !text || flightAbort || outOverflow) {
        world.importError = fixedReadFault()
        world.revision = (world.revision || 0) + 1
        return
      }
      api.importText(world, text)
      return
    }
    if (kind === "copy") {
      var copyErr = errBuf || ""
      if (code === 0) bumpStatus("Copied the course.")
      else if (copyErr.indexOf("MISSING") >= 0) bumpStatus("Could not copy the course. wl-copy is missing.")
      else if (copyErr.indexOf("TIMEOUT") >= 0) bumpStatus("Could not copy the course. It timed out.")
      else bumpStatus("Could not copy the course.")
      return
    }
    if (kind === "export") {
      if (code === 0) bumpStatus("Exported the course.")
      else bumpStatus("Could not save.")
      return
    }
    if (kind === "save-course" && code === 0) noteDigest(jobCourseId, jobBody)
    if (kind === "delete-course" && code === 0) dropDigest(jobCourseId)
    if ((kind === "save-settings" || kind === "save-scores" || kind === "save-course") && code !== 0) {
      saveNotBefore = Date.now() + 4000
      if (world) {
        world.savePending = true
        world.status = "Could not save."
        world.revision = (world.revision || 0) + 1
      }
    }
    if (kind === "delete-course" && code !== 0) bumpStatus("Left a course file in place.")
    if (kind === "launcher") {
      if (!world) return
      if (code === 0) {
        if (world.status.indexOf("Left ") === 0 || world.status.indexOf("Refused ") === 0)
          bumpStatus("")
        return
      }
      var raw = (errBuf || "").split("\n")[0]
      var note = ""
      for (var i = 0; i < raw.length && note.length < 140; i++) {
        var code = raw.charCodeAt(i)
        if (code >= 32 && code < 127) note += raw.charAt(i)
      }
      if (!note) note = "Left the launcher file in place."
      bumpStatus(note)
    }
  }

  function finishFlight(code) {
    if (!busy || flight === closedFlight) return
    closedFlight = flight
    deadline.stop()
    grace.stop()
    failWatch.stop()
    var kind = jobKind
    var codeNow = code
    var text = (flightAbort || outOverflow) ? "" : outBuf
    var aborted = flightAbort || outOverflow
    busy = false
    if (kind.indexOf("save") === 0 || kind === "delete-course")
      saveJobs = Math.max(0, saveJobs - 1)
    // applyJob may start the next flight (a coalesced theme read, a course
    // file). Leave that flight's kind and buffers alone.
    applyJob(kind, aborted && codeNow === 0 ? 3 : codeNow, text)
    if (!busy) {
      jobKind = ""
      jobBody = ""
      jobArg = ""
      jobCourseId = ""
      outBuf = ""
      outUnits = 0
      errBuf = ""
      errUnits = 0
    }
    pump()
  }

  // One theme read at a time. A request that arrives while that read is in
  // flight is kept and run as soon as it finishes, so themePending cannot
  // stick and a theme change is never dropped.
  function readTheme() {
    if (themePending) {
      themeAgain = true
      return
    }
    themePending = true
    themeAgain = false
    enqueue({ op: "read-theme", kind: "theme" })
  }

  function importClipboard() {
    enqueue({ op: "paste", kind: "paste" })
  }

  function refreshInbox() {
    enqueue({ op: "list-inbox", kind: "inbox" })
  }

  function readInbox(name) {
    if (!inboxOk(name)) {
      if (world) {
        world.importError = "Could not read that course."
        world.revision = (world.revision || 0) + 1
      }
      return
    }
    enqueue({ op: "read-inbox", arg: name, kind: "inbox-read" })
  }

  function exportCourse() {
    if (!world || !world.course) return
    var json = canonical(world.course)
    if (!json) return
    enqueue({ op: "copy", kind: "copy", body: json })
    var id = String(world.course.id || "")
    if (idOk(id)) enqueue({ op: "write-export", arg: id, kind: "export", body: json, courseId: id })
  }

  function courseById(id) {
    if (!id) return null
    var builtin = Courses.OmaCourses.byId(id)
    if (builtin) return builtin
    var customs = world && world.customs ? world.customs : []
    for (var i = 0; i < customs.length; i++) {
      if (customs[i] && customs[i].id === id) return customs[i]
    }
    if (world && world.course && world.course.id === id) return world.course
    return null
  }

  // Clipboard only. Export still writes a file as well.
  function copyCourse(id) {
    var course = courseById(id)
    var json = course ? canonical(course) : ""
    if (!json || json.length > 240000) {
      bumpStatus("Could not copy the course.")
      return
    }
    enqueue({ op: "copy", kind: "copy", body: json })
  }

  function flushSave() {
    if (!bootDone || !api || !world) return
    if (saveJobs > 0) return
    if (Date.now() < saveNotBefore) return
    if (!world.savePending && !(world.deletedIds && world.deletedIds.length)) return
    var pack = api.takeSave(world)
    if (!pack) return
    var n = 0
    if (!settingsBlocked) {
      enqueue({ op: "write", arg: "settings", kind: "save-settings", body: JSON.stringify(pack.settings) })
      n++
    }
    if (!scoresBlocked) {
      enqueue({ op: "write", arg: "scores", kind: "save-scores", body: JSON.stringify(pack.best) })
      n++
    }
    if (!coursesBlocked) {
      var customs = pack.customs || []
      for (var i = 0; i < customs.length; i++) {
        var course = customs[i]
        if (!course || !idOk(course.id)) continue
        var json = canonical(course)
        if (!json || courseDigest[course.id] === json) continue
        enqueue({ op: "write-course", arg: course.id, kind: "save-course", body: json, courseId: course.id })
        n++
      }
      var deleted = pack.deleted || []
      for (var d = 0; d < deleted.length; d++) {
        var id = String(deleted[d] || "")
        if (!idOk(id)) continue
        enqueue({ op: "delete-course", arg: id, kind: "delete-course", courseId: id })
        n++
      }
    }
    saveJobs = n
  }

  function boot() {
    api = Session.OmaSession.bind({
      engine: Engine.OmaEngine,
      course: Course.OmaCourse,
      rules: Rules.OmaRules,
      courses: Courses.OmaCourses,
      motion: Motion.OmaMotion,
      intro: Intro.OmaIntro
    })
    world = api.create()
    world.allowEditor = false
    enqueue({ op: "read", arg: "settings", kind: "boot-settings" })
    enqueue({ op: "read", arg: "scores", kind: "boot-scores" })
    enqueue({ op: "list-courses", kind: "boot-list" })
  }

  Timer {
    id: deadline
    interval: 8000
    repeat: false
    onTriggered: root.stopFlight()
  }

  Timer {
    id: grace
    interval: 700
    repeat: false
    onTriggered: if (proc.running) proc.signal(9)
  }

  Timer {
    interval: 400
    repeat: true
    running: true
    onTriggered: root.flushSave()
  }

  Process {
    id: proc
    clearEnvironment: true
    environment: ({
      PATH: "/usr/bin",
      WAYLAND_DISPLAY: Quickshell.env("WAYLAND_DISPLAY") || "",
      XDG_RUNTIME_DIR: Quickshell.env("XDG_RUNTIME_DIR") || ""
    })
    stdinEnabled: false
    stdout: SplitParser {
      splitMarker: ""
      onRead: function(chunk) { root.pushOut(chunk) }
    }
    stderr: SplitParser {
      splitMarker: ""
      onRead: function(chunk) { root.pushErr(chunk) }
    }
    onStarted: {
      if (root.cancelEarly || root.flightAbort) {
        var pid = root.pidOf()
        if (pid) proc.signal(15)
        grace.restart()
        return
      }
      if (stdinEnabled && root.jobWrite) {
        write(root.jobBody)
        stdinEnabled = false
      }
    }
    onExited: function(code) {
      failWatch.stop()
      root.finishFlight(code)
    }
    onRunningChanged: {
      // FailedToStart never emits exited. A normal exit emits both, so the
      // real code wins and this timer only covers a start that never began.
      if (running || !root.busy || root.jobKind === "") return
      root.failFlight = root.flight
      failWatch.restart()
    }
  }

  Timer {
    id: failWatch
    interval: 40
    repeat: false
    onTriggered: {
      if (!root.busy || root.flight !== root.failFlight || proc.running) return
      root.finishFlight(3)
    }
  }

  Theme {
    id: theme
    objectName: "theme"
    onFileNeeded: root.readTheme()
  }
  FileView {
    id: mmProbe
    printErrors: false
    blockAllReads: true
    preload: false
    watchChanges: false
  }

  Loader {
    id: sfxLoad
    asynchronous: false
    onStatusChanged: root.noteSoundStatus()
  }

  Timer {
    interval: 32
    repeat: true
    running: root.surface !== ""
    onTriggered: {
      if (root.world) root.world.reduceMotion = root.reduceMotion
      root.drainSfx()
    }
  }

  IpcHandler {
    id: ipc
    target: "io.github.07dcolem.omaputt"
    function openPanel(): string { return root.openPanel() }
    function openWindow(): string { return root.openWindow() }
    function openFullscreen(): string { return root.openFullscreen() }
    function close(): string { return root.close() }
    function removeLauncher(): string {
      root.enqueue({ op: "launcher-remove", kind: "launcher" })
      return "removing"
    }
    Component.onCompleted: {
      // QML cannot declare function open-panel(). defineProperty keeps the
      // name enumerable so the shell's for-in scan sees it. Length stays 0.
      var pairs = [
        ["open-panel", openPanel],
        ["open-window", openWindow],
        ["open-fullscreen", openFullscreen]
      ]
      for (var i = 0; i < pairs.length; i++) {
        Object.defineProperty(ipc, pairs[i][0], {
          enumerable: true,
          configurable: true,
          writable: true,
          value: pairs[i][1]
        })
      }
    }
  }

  FloatingWindow {
    id: window
    title: "OmaPutt"
    minimumSize: Qt.size(640, 480)
    implicitWidth: 960
    implicitHeight: 700
    color: root.windowColor
    visible: false
    property bool focusHooked: false

    function armGame() {
      if (windowGame) windowGame.armFocus(false)
    }

    // forceActiveFocus before the Qt window is active does not stick.
    // Retry when the backing window actually becomes active.
    function hookFocus() {
      if (focusHooked) return
      var backing = null
      try { backing = window._backingWindow } catch (err) { backing = null }
      if (!backing) return
      var sig = null
      try { sig = backing.activeChanged } catch (err2) { sig = null }
      if (!sig || !sig.connect) return
      focusHooked = true
      sig.connect(function() {
        var on = false
        try { on = backing.active === true } catch (err3) { on = false }
        if (on) window.armGame()
      })
    }

    onVisibleChanged: {
      if (!visible && root.surface === "window") root.close()
      if (visible) {
        hookFocus()
        armGame()
      }
    }
    Component.onCompleted: hookFocus()

    GameView {
      id: windowGame
      anchors.fill: parent
      world: root.world
      api: root.api
      colors: root.colors
      soundAvailable: root.soundAvailable
      fontFamily: root.fontFamily
      allowEditor: true
      hostName: "window"
      reduceMotion: root.reduceMotion
      active: root.surface === "window"
      inboxNames: root.inboxNames
      onCloseRequested: root.close()
      onSurfaceRequested: function(name) { root.showSurface(name) }
      onExportRequested: root.exportCourse()
      onCopyRequested: function(id) { root.copyCourse(id) }
      onClipboardRequested: root.importClipboard()
      onInboxRequested: function(name) { root.readInbox(name) }
      onInboxRefresh: root.refreshInbox()
      onLauncherRequested: function(op) {
        if (op === "on") root.enqueue({ op: "launcher-on", kind: "launcher" })
        else if (op === "off") root.enqueue({ op: "launcher-off", kind: "launcher" })
      }
    }
  }

  Component.onCompleted: {
    boot()
    armSound()
  }
  Component.onDestruction: {
    hush()
    deadline.stop()
    grace.stop()
    if (proc.running) proc.signal(15)
  }
}
