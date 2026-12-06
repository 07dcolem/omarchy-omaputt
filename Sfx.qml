import QtQuick
import QtMultimedia

// Fixed allowlist. Nothing else is played. The round starts muted; the
// service simply does not call play() while mute is on.
Item {
  id: root

  property var world: null

  SoundEffect { id: putt; source: Qt.resolvedUrl("sounds/putt.wav") }
  SoundEffect { id: wall; source: Qt.resolvedUrl("sounds/wall.wav") }
  SoundEffect { id: sand; source: Qt.resolvedUrl("sounds/sand.wav") }
  SoundEffect { id: splash; source: Qt.resolvedUrl("sounds/splash.wav") }
  SoundEffect { id: cup; source: Qt.resolvedUrl("sounds/cup.wav") }
  SoundEffect { id: tick; source: Qt.resolvedUrl("sounds/tick.wav") }

  function play(name) {
    var effect = null
    if (name === "putt") effect = putt
    else if (name === "wall") effect = wall
    else if (name === "sand") effect = sand
    else if (name === "splash") effect = splash
    else if (name === "cup") effect = cup
    else if (name === "tick") effect = tick
    if (effect)
      effect.play()
  }

  // The session pushes names onto world.sfx. Shift them off so each plays once.
  function consume() {
    if (!world) return
    var q = world.sfx
    if (!q) return
    var muted = !!(world.settings && world.settings.muted)
    if (typeof q === "string") {
      if (!muted) play(q)
      world.sfx = []
      return
    }
    var n = q.length ? Math.min(8, q.length) : 0
    for (var i = 0; i < n; i++) {
      var name = q.shift()
      if (!muted) play(name)
    }
  }

  Timer {
    interval: 40
    repeat: true
    running: root.world !== null
    onTriggered: root.consume()
  }
}
