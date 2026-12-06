// Scoring words and lie names. No QML imports.
.pragma library
var OmaRules = (function () {
  var DIRS = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"]

  function cardinal(angle) {
    var a = angle % (Math.PI * 2)
    if (a < 0) a += Math.PI * 2
    var i = Math.round(a / (Math.PI / 4)) % 8
    return DIRS[i] || "E"
  }

  function windText(angle, mph) {
    if (mph < 1) return "Calm"
    return cardinal(angle) + "  " + mph + " mph"
  }

  function scoreWord(strokes, par) {
    if (strokes <= 1) return "Hole in one"
    var d = strokes - par
    if (d <= -3) return "Albatross"
    if (d === -2) return "Eagle"
    if (d === -1) return "Birdie"
    if (d === 0) return "Par"
    if (d === 1) return "Bogey"
    if (d === 2) return "Double bogey"
    return "+" + d
  }

  function relLabel(strokes, par) {
    var d = strokes - par
    if (d === 0) return "E"
    return d > 0 ? "+" + d : String(d)
  }

  // "1 stroke" only. Zero and every other count stay plural.
  function strokeLabel(n) {
    var count = typeof n === "number" ? n : 0
    if (count === 1) return "1 stroke"
    return count + " strokes"
  }

  function lieName(surface) {
    if (surface === "green") return "Green"
    if (surface === "fairway") return "Fairway"
    if (surface === "rough") return "Rough"
    if (surface === "sand") return "Sand"
    if (surface === "water") return "Water"
    if (surface === "wall") return "Rail"
    return "Rough ground"
  }

  return {
    cardinal: cardinal,
    windText: windText,
    scoreWord: scoreWord,
    relLabel: relLabel,
    strokeLabel: strokeLabel,
    lieName: lieName
  }
})()
if (typeof module !== "undefined") module.exports = OmaRules
