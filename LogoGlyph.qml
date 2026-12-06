import QtQuick
import QtQuick.Shapes

// Flag, pole, cup, and ball from assets/logo.svg, fitted to the ink
// (not the full 256 tile). One ink color on the bar. accent uses theme colors.
Item {
  id: root

  property color ink: "white"
  property bool accent: false
  property bool titleMark: false
  property var colors: null
  // Height of the ink. Width follows the flag-and-cup box (125 by 154).
  property real size: 15

  focus: false
  activeFocusOnTab: false

  implicitWidth: size * 125 / 154
  implicitHeight: size
  clip: true

  function px(v) { return (v - 66) / 125 * width }
  function py(v) { return (v - 52) / 154 * height }

  function part(name) {
    var pal = colors
    if (titleMark) {
      var chosen = ink
      if (pal) {
        if (name === "ball") {
          if (typeof pal.ball === "string" && pal.ball.length > 0) chosen = pal.ball
          else if (typeof pal.text === "string" && pal.text.length > 0) chosen = pal.text
        } else if (typeof pal.accent === "string" && pal.accent.length > 0) {
          chosen = pal.accent
        } else if (typeof pal.button === "string" && pal.button.length > 0) {
          chosen = pal.button
        }
      }
      return chosen
    }
    if (!accent || !pal) return ink
    var value = pal[name]
    if (typeof value === "string" && value.length > 0) return value
    return ink
  }

  Shape {
    anchors.fill: parent
    preferredRendererType: Shape.CurveRenderer

    ShapePath {
      strokeColor: root.part("cup")
      strokeWidth: Math.max(1, root.width * (12 / 125))
      fillColor: "transparent"
      capStyle: ShapePath.FlatCap
      startX: root.px(66)
      startY: root.py(190)
      PathArc {
        x: root.px(190)
        y: root.py(190)
        radiusX: root.width * (62 / 125)
        radiusY: root.height * (16 / 154)
        useLargeArc: true
      }
      PathArc {
        x: root.px(66)
        y: root.py(190)
        radiusX: root.width * (62 / 125)
        radiusY: root.height * (16 / 154)
        useLargeArc: true
      }
    }

    ShapePath {
      strokeColor: root.part("pole")
      strokeWidth: Math.max(1, root.width * (12 / 125))
      fillColor: "transparent"
      capStyle: ShapePath.RoundCap
      startX: root.px(112)
      startY: root.py(186)
      PathLine { x: root.px(112); y: root.py(58) }
    }

    ShapePath {
      strokeColor: root.part("flag")
      strokeWidth: 1
      fillColor: root.part("flag")
      startX: root.px(118)
      startY: root.py(58)
      PathLine { x: root.px(178); y: root.py(82) }
      PathLine { x: root.px(118); y: root.py(106) }
      PathLine { x: root.px(118); y: root.py(58) }
    }

    ShapePath {
      strokeColor: root.part("ball")
      strokeWidth: 1
      fillColor: root.part("ball")
      startX: root.px(175)
      startY: root.py(146)
      PathArc {
        x: root.px(149)
        y: root.py(146)
        radiusX: root.width * (13 / 125)
        radiusY: root.height * (13 / 154)
        useLargeArc: true
      }
      PathArc {
        x: root.px(175)
        y: root.py(146)
        radiusX: root.width * (13 / 125)
        radiusY: root.height * (13 / 154)
        useLargeArc: true
      }
    }
  }
}
