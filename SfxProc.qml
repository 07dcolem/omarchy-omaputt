import QtQuick
import Quickshell
import Quickshell.Io

// Plays the eight bundled WAVs when QtMultimedia is not installed.
// argv is only [absolute player, absolute wav]. No shell and no names from
// the course, the hole, or the user. The round starts muted.
Item {
  id: root

  property var world: null
  property string playerBin: ""
  readonly property bool ready: playerBin === "/usr/bin/pw-play" || playerBin === "/usr/bin/paplay"
  readonly property int gapMs: 60
  readonly property int killMs: 3000

  property string rootDir: ""
  property var playedAt: ({})

  function localFromUrl(url) {
    var text = String(url || "")
    if (text.indexOf("file://") !== 0) return ""
    text = text.substring(7)
    try { text = decodeURIComponent(text) } catch (err) { return "" }
    if (!text || text.charAt(0) !== "/") return ""
    if (text.indexOf("\0") >= 0 || text.indexOf("\n") >= 0 || text.indexOf("\r") >= 0) return ""
    return text
  }

  function pluginRoot() {
    if (rootDir) return rootDir
    var dir = localFromUrl(Qt.resolvedUrl("."))
    if (!dir) {
      var own = localFromUrl(Qt.resolvedUrl("SfxProc.qml"))
      var slash = own.lastIndexOf("/")
      if (slash <= 0) return ""
      dir = own.substring(0, slash)
    }
    while (dir.length > 1 && dir.charAt(dir.length - 1) === "/")
      dir = dir.substring(0, dir.length - 1)
    if (!dir || dir.indexOf("..") >= 0) return ""
    rootDir = dir
    return dir
  }

  function allowFile(name) {
    if (name === "putt") return "putt.wav"
    if (name === "wall") return "wall.wav"
    if (name === "sand") return "sand.wav"
    if (name === "splash") return "splash.wav"
    if (name === "cup") return "cup.wav"
    if (name === "tick") return "tick.wav"
    if (name === "honk") return "honk.wav"
    if (name === "cheer") return "cheer.wav"
    return ""
  }

  function wavFor(name) {
    var file = allowFile(name)
    if (!file) return ""
    var base = pluginRoot()
    if (!base) return ""
    var resolved = localFromUrl(Qt.resolvedUrl("sounds/" + file))
    var expect = base + "/sounds/" + file
    if (resolved !== expect) return ""
    if (resolved.indexOf(base + "/sounds/") !== 0) return ""
    return resolved
  }

  function fileExists(path) {
    if (path !== "/usr/bin/pw-play" && path !== "/usr/bin/paplay") return false
    probe.path = path
    var text = ""
    try { text = String(probe.text() || "") } catch (err) { text = "" }
    probe.path = ""
    return text.length > 0
  }

  function probePlayer() {
    if (fileExists("/usr/bin/pw-play")) playerBin = "/usr/bin/pw-play"
    else if (fileExists("/usr/bin/paplay")) playerBin = "/usr/bin/paplay"
    else playerBin = ""
  }

  function mutedNow() {
    if (!world || !world.settings) return true
    return world.settings.muted !== false
  }

  function tooSoon(name, now) {
    var at = playedAt[name]
    if (typeof at !== "number") return false
    return (now - at) < gapMs
  }

  function markPlayed(name, now) {
    var next = {}
    var keys = ["putt", "wall", "sand", "splash", "cup", "tick", "honk", "cheer"]
    for (var i = 0; i < keys.length; i++) {
      if (typeof playedAt[keys[i]] === "number") next[keys[i]] = playedAt[keys[i]]
    }
    next[name] = now
    playedAt = next
  }

  function freeSlot() {
    if (!slotA.running) return slotA
    if (!slotB.running) return slotB
    return null
  }

  function killOne(slot) {
    if (!slot || !slot.running) return
    try { slot.signal(9) } catch (err) {}
  }

  function silence() {
    timerA.stop()
    timerB.stop()
    killOne(slotA)
    killOne(slotB)
  }

  function play(name) {
    if (mutedNow()) return
    if (!ready) return
    var wav = wavFor(name)
    if (!wav) return
    var now = Date.now()
    if (tooSoon(name, now)) return
    var slot = freeSlot()
    if (!slot) return
    markPlayed(name, now)
    var argv = [playerBin, wav]
    slot.command = argv
    if (slot === slotA) timerA.restart()
    else timerB.restart()
    slot.running = true
  }

  Timer {
    interval: 40
    repeat: true
    running: slotA.running || slotB.running
    onTriggered: if (root.mutedNow()) root.silence()
  }

  FileView {
    id: probe
    printErrors: false
    blockAllReads: true
    preload: false
    watchChanges: false
  }

  Process {
    id: slotA
    clearEnvironment: true
    environment: ({
      PATH: "/usr/bin",
      WAYLAND_DISPLAY: Quickshell.env("WAYLAND_DISPLAY") || "",
      XDG_RUNTIME_DIR: Quickshell.env("XDG_RUNTIME_DIR") || ""
    })
    stdinEnabled: false
    onRunningChanged: if (!running) timerA.stop()
    onExited: function(code) { timerA.stop() }
  }
  Timer {
    id: timerA
    interval: root.killMs
    repeat: false
    onTriggered: root.killOne(slotA)
  }

  Process {
    id: slotB
    clearEnvironment: true
    environment: ({
      PATH: "/usr/bin",
      WAYLAND_DISPLAY: Quickshell.env("WAYLAND_DISPLAY") || "",
      XDG_RUNTIME_DIR: Quickshell.env("XDG_RUNTIME_DIR") || ""
    })
    stdinEnabled: false
    onRunningChanged: if (!running) timerB.stop()
    onExited: function(code) { timerB.stop() }
  }
  Timer {
    id: timerB
    interval: root.killMs
    repeat: false
    onTriggered: root.killOne(slotB)
  }

  Component.onCompleted: probePlayer()
  Component.onDestruction: silence()
}
