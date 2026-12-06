import QtQuick
import qs.Commons as Commons
import "js/Palette.js" as PaletteJs

// Live theme. Commons.Color is always available. The active colors.toml is
// optional and arrives through applyFile() after a short debounce.
Item {
  id: root

  property color background: Commons.Color.background
  property color foreground: Commons.Color.foreground
  property color accent: Commons.Color.accent
  property color muted: Commons.Color.muted
  property color urgent: Commons.Color.urgent
  property color warning: Commons.Color.warning

  property var fileRoles: ({})
  property var colors: ({})
  property int generation: 0

  signal fileNeeded()

  function hexOf(color) {
    var text = String(color)
    if (text.length === 9 && text.charAt(0) === "#")
      return ("#" + text.substring(3)).toLowerCase()
    if (text.length === 7 && text.charAt(0) === "#")
      return text.toLowerCase()
    return ""
  }

  function valid(hex) {
    return /^#[0-9a-f]{6}$/.test(hex || "")
  }

  function rederive() {
    var roles = {
      background: hexOf(background),
      foreground: hexOf(foreground),
      accent: hexOf(accent),
      muted: hexOf(muted),
      urgent: hexOf(urgent),
      warning: hexOf(warning)
    }
    // Live Commons colors stay. The file may only add hue roles.
    var allow = {
      red: true, yellow: true, green: true, blue: true,
      cyan: true, magenta: true, orange: true, brown: true
    }
    var extra = fileRoles || {}
    var keys = Object.keys(extra)
    for (var i = 0; i < keys.length; i++) {
      if (allow[keys[i]] && valid(extra[keys[i]]))
        roles[keys[i]] = extra[keys[i]]
    }
    var derived = PaletteJs.OmaPalette.derive(roles)
    colors = derived
    generation += 1
  }

  function applyFile(text) {
    var next = {}
    var allow = {
      red: true, yellow: true, green: true, blue: true,
      cyan: true, magenta: true, orange: true, brown: true
    }
    try {
      var parsed = JSON.parse(String(text || "{}"))
      if (parsed && typeof parsed === "object") {
        var keys = Object.keys(parsed)
        for (var i = 0; i < keys.length && i < 16; i++) {
          var value = String(parsed[keys[i]] || "").toLowerCase()
          if (allow[keys[i]] && valid(value))
            next[keys[i]] = value
        }
      }
    } catch (e) {
      next = {}
    }
    fileRoles = next
    rederive()
  }

  function pullFile() {
    fileNeeded()
  }

  onBackgroundChanged: debounce.restart()
  onForegroundChanged: debounce.restart()
  onAccentChanged: debounce.restart()
  onMutedChanged: debounce.restart()
  onUrgentChanged: debounce.restart()
  onWarningChanged: debounce.restart()

  Timer {
    id: debounce
    interval: 150
    repeat: false
    onTriggered: {
      root.rederive()
      root.pullFile()
    }
  }

  Component.onCompleted: {
    rederive()
    // Ask once at startup. Color changes debounce and ask again.
    pullFile()
  }
}
