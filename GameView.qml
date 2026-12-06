import QtQuick
import "js/Palette.js" as PaletteJs
import "js/Layout.js" as LayoutJs

// One course view for the panel, the window, and full screen.
// Terrain is a Canvas. The ball, flag, aim line, and HUD are scene items.
// This file does not import Quickshell or the shell Commons module.
Item {
  id: root

  property var world: null
  property var api: null
  property var colors: null
  property bool soundAvailable: false
  property string soundNote: "Sound unavailable (no QtMultimedia, pw-play or paplay)"
  property string fontFamily: "sans-serif"
  property bool allowEditor: false
  property bool active: false
  property string hostName: "panel"
  focus: true
  property var inboxNames: []

  signal closeRequested()
  signal surfaceRequested(string name)
  signal exportRequested()
  signal clipboardRequested()
  signal inboxRequested(string name)
  signal inboxRefresh()
  signal launcherRequested(string op)

  property var holeObj: null
  property string screenName: "picker"
  property string overlayName: ""
  property string courseName: ""
  property string courseId: ""
  property string holeName: ""
  property string authorName: ""
  property string statusLine: ""
  property string messageLine: ""
  property string holeWord: ""
  property string windLabel: ""
  property string lieLabel: ""
  property string toolName: "green"
  property int holeNumber: 1
  property int holeCount: 0
  property int par: 3
  property int strokes: 0
  property int roundStrokes: 0
  property string roundRel: "E"
  property real aimAngle: -1.57
  property real aimPower: 0
  property bool aimActive: false
  property real ballX: 1
  property real ballY: 1
  property real cupX: 1
  property real cupY: 1
  property real windAngle: 0
  property real windMph: 0
  property bool terrainOn: false
  property real inspectX: 0
  property real inspectY: 0
  property real inspectZoom: 1
  property real trauma: 0
  property bool muted: true
  property bool shakeOn: true
  property bool launcherOn: false
  property bool customCourse: false
  property string phaseName: "aim"
  property var bits: []
  property var menuItems: []
  property var menuScroll: []
  property var menuPin: []
  property int menuIndex: 0
  property string pickerCourse: ""
  property bool pickerChose: false
  property int focusTries: 0
  property real teeX: 1
  property real teeY: 1
  property string holeSummary: ""
  property string menuSig: ""
  property string helpBody: ""
  property string cardBody: ""
  property string importLine: ""
  property int cursorC: 0
  property int cursorR: 0
  property real sinkT: 0
  property int cols: 1
  property int rows: 1
  property string paintKey: ""
  property bool ornamentMill: false

  // Card insets around this view. The bar host fills them from the popup frame.
  property int frameLeft: 0
  property int frameRight: 0
  property int frameTop: 0
  property int frameBottom: 0
  property real fitScreenW: 1920
  property real fitScreenH: 1080
  property real fitCapW: 0
  property real fitCapH: 0

  // Play zoom is a camera on the field. It is not stored in the round.
  property bool playZoomOn: false
  property real playZoom: LayoutJs.OmaLayout.ZOOM_DEFAULT
  property real playCamX: 0
  property real playCamY: 0
  property real playLayerX: 0
  property real playLayerY: 0
  property bool playPointerIn: false
  property real playPointerX: 0
  property real playPointerY: 0
  property real playPointerQuiet: 1000
  property bool playDragging: false
  readonly property bool playZoomLive: playZoomOn && hostName !== "panel" && screenName === "play" && !terrainOn
  property bool reduceMotion: false
  property bool weatherOn: true
  property string weatherType: "clear"
  property string weatherLabel: ""
  property real weatherPhase: 0
  // Hash seed stays a JS number. A QML real would round it past 2^24.
  property var weatherSeed: 0
  property real simTime: 0
  property var penguinBits: []
  property real zoomWindX: 8
  property real zoomWindY: 8
  readonly property int panelLogo: LayoutJs.OmaLayout.LOGO
  readonly property bool panelHaveHole: cols >= 4 && rows >= 4
  readonly property var panelFit: LayoutJs.OmaLayout.panelContent({
    cols: cols,
    rows: rows,
    haveHole: panelHaveHole,
    screenW: fitScreenW,
    screenH: fitScreenH,
    maxW: fitCapW,
    maxH: fitCapH,
    frameLeft: frameLeft,
    frameRight: frameRight,
    frameTop: frameTop,
    frameBottom: frameBottom
  })
  readonly property int panelNeedWidth: panelFit.contentWidth
  readonly property int panelNeedHeight: panelFit.contentHeight

  // fitTile ignores the bars, so the type size does not loop through them.
  // The panel type stays at 14 so a wider card does not grow the bars and
  // ask for a new width.
  readonly property real fitTile: {
    if (cols < 1 || rows < 1 || width < 1 || height < 1) return 8
    return Math.max(4, Math.floor(Math.min(width / cols, height / rows)))
  }
  readonly property int hudText: hostName === "panel" ? 14 : Math.max(16, Math.min(32, Math.round(fitTile * 0.46)))
  readonly property int meterH: hostName === "panel" ? 8 : Math.max(14, Math.min(22, Math.round(fitTile * 0.32)))
  readonly property int topBar: {
    if (screenName === "play") {
      if (hostName === "panel") return LayoutJs.OmaLayout.PANEL_TOP
      return Math.max(52, hudText + 22)
    }
    if (screenName === "editor") return 36
    return 8
  }
  readonly property int bottomBar: {
    if (screenName === "editor" && allowEditor) return 220
    if (screenName === "play") {
      if (hostName === "panel") return LayoutJs.OmaLayout.PANEL_BOTTOM
      return meterH + 64 + Math.max(16, Math.round(hudText * 0.7))
    }
    return 28
  }
  readonly property real tile: {
    if (cols < 1 || rows < 1) return 8
    var availW
    var availH
    if (hostName === "panel") {
      availW = Math.max(1, width - LayoutJs.OmaLayout.STAGE_INSET)
      availH = Math.max(1, height - topBar - bottomBar)
    } else {
      var hud = topBar + bottomBar
      availW = Math.max(1, width - hud)
      availH = Math.max(1, height - hud)
    }
    return Math.max(4, Math.floor(Math.min(availW / cols, availH / rows)))
  }
  readonly property bool showMenu: menuItems.length > 0

  onActiveChanged: if (active) {
    pull()
    canvas.requestPaint()
    armFocus(false)
  }

  // The surface can become visible before the window is the active one.
  // Retry until this view, or a control inside it, actually holds focus.
  function armFocus(force) {
    if (!active) return
    if (!force) {
      var held = controlFocused()
      if (activeFocus || (held && held.visible !== false)) return
    }
    focusTries = 0
    forceActiveFocus()
    focusKick.restart()
  }

  function tone(key, fallback) {
    var pal = colors || {}
    var value = pal ? pal[key] : ""
    if (typeof value === "string" && value.length > 0) return value
    return "transparent"
  }

  // Dotted aim line. Length is power. The halo is drawn first so the mark
  // still reads on sand, water, and walls.
  function paintAim(ctx, tile, w) {
    if (!ctx || !w || root.screenName !== "play" || root.terrainOn) return
    if (w.overlay || !w.sim || w.sim.phase !== "aim" || !w.aim) return
    var power = w.aim.power || 0
    var ink = tone("aim")
    var halo = tone("aimHalo")
    if (!ink || ink === "transparent") return
    var ang = w.aim.angle
    var dx = Math.cos(ang)
    var dy = Math.sin(ang)
    var bx = w.sim.ball.x * tile
    var by = w.sim.ball.y * tile
    var dot = Math.max(3, tile * 0.16)
    // Zero power still shows a short stub and the arrowhead, so keyboard
    // aim is visible before the player charges.
    var stub = Math.max(dot * 4.2, tile * 0.95)
    var len = Math.max(stub, power * tile * 5.2)
    if (root.weatherType === "fog") len = Math.min(len, Math.max(stub, tile * 1.55))
    var wing = Math.max(dot * 1.8, 8)
    var gap = dot * 1.45
    var start = Math.max(dot, tile * 0.24)
    var travel = start
    var haloR = dot / 2 + Math.max(2, tile * 0.06)
    while (travel < len - wing * 0.35) {
      var cx = bx + dx * travel
      var cy = by + dy * travel
      if (halo && halo !== "transparent") {
        ctx.fillStyle = halo
        ctx.beginPath()
        ctx.arc(cx, cy, haloR, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = ink
      ctx.beginPath()
      ctx.arc(cx, cy, dot / 2, 0, Math.PI * 2)
      ctx.fill()
      travel += gap
    }
    var px = -dy
    var py = dx
    function tip(scale, color) {
      var reach = len + wing * 0.08 * scale
      var ax = bx + dx * reach
      var ay = by + dy * reach
      var back = wing * scale
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.lineTo(ax - dx * back + px * back * 0.55, ay - dy * back + py * back * 0.55)
      ctx.lineTo(ax - dx * back - px * back * 0.55, ay - dy * back - py * back * 0.55)
      ctx.closePath()
      ctx.fill()
    }
    if (halo && halo !== "transparent") tip(1.35, halo)
    tip(1, ink)
  }

  function farEnough(x, y, tile, birdR) {
    var extra = birdR > 0 ? birdR : 0
    var gap = extra > 0 ? tile * 0.7 + extra * 0.5 : tile * 0.62
    var dx = x - ballX * tile
    var dy = y - ballY * tile
    if (dx * dx + dy * dy < gap * gap) return false
    dx = x - cupX * tile
    dy = y - cupY * tile
    if (dx * dx + dy * dy < gap * gap) return false
    if (extra > 0 && aimTooClose(x, y, tile, gap)) return false
    return true
  }

  // Aim preview is a segment from the ball. A bird has to stay off it.
  function aimTooClose(x, y, tile, gap) {
    if (phaseName !== "aim" || screenName !== "play" || terrainOn || overlayName) return false
    var ang = aimAngle || 0
    var len = Math.max(tile * 0.95, (aimPower || 0) * tile * 5.2)
    var bx = ballX * tile
    var by = ballY * tile
    var x2 = bx + Math.cos(ang) * len
    var y2 = by + Math.sin(ang) * len
    var vx = x2 - bx
    var vy = y2 - by
    var len2 = vx * vx + vy * vy
    var t = 0
    if (len2 > 1e-6) {
      t = ((x - bx) * vx + (y - by) * vy) / len2
      if (t < 0) t = 0
      else if (t > 1) t = 1
    }
    var qx = bx + vx * t - x
    var qy = by + vy * t - y
    return qx * qx + qy * qy < gap * gap
  }

  // Original bird. size is the feet-to-head height in pixels. pose is optional;
  // a missing pose is the small upright HUD icon.
  function paintPenguin(ctx, x, y, size, rot, pal, pose) {
    if (!ctx || !pal) return
    var H = size > 3 ? size : 8
    var action = "stand"
    var facing = 1
    var squash = 1
    var flap = 0
    var umbrella = false
    var compact = !pose
    if (pose) {
      action = pose.action || "stand"
      if (pose.facing < 0) facing = -1
      if (pose.squash > 0) squash = pose.squash
      flap = pose.flap || 0
      umbrella = !!pose.umbrella
      compact = !!pose.compact
    }
    if (squash < 0.55) squash = 0.55
    if (squash > 1.35) squash = 1.35
    if (flap > 1) flap = 1
    if (flap < -1) flap = -1
    function chan(hex, i) {
      var h = String(hex || "")
      if (h.charAt(0) === "#") h = h.substring(1)
      if (h.length < 6) return 128
      var n = parseInt(h.substring(i, i + 2), 16)
      return n === n ? n : 128
    }
    function lum(hex) {
      return chan(hex, 0) * 3 + chan(hex, 2) * 6 + chan(hex, 4)
    }
    var bodyInk = pal.cup || pal.text || "#243040"
    var bellyInk = pal.ball || "#f7f4ef"
    if (lum(bellyInk) < lum(bodyInk)) {
      var swapInk = bodyInk
      bodyInk = bellyInk
      bellyInk = swapInk
    }
    if (lum(bellyInk) < lum(bodyInk) + 30) {
      if (pal.aimHalo && lum(pal.aimHalo) > lum(bellyInk)) bellyInk = pal.aimHalo
      else if (pal.text && lum(pal.text) > lum(bellyInk)) bellyInk = pal.text
    }
    var beakInk = pal.flag || pal.accent || bellyInk
    var pupilInk = pal.ballRing || bodyInk
    var rim = Math.max(1, H * 0.04)
    function egg(cx, cy, rx, ry) {
      ctx.beginPath()
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(rx > 0.4 ? rx : 0.4, ry > 0.4 ? ry : 0.4)
      ctx.arc(0, 0, 1, 0, Math.PI * 2)
      ctx.restore()
      ctx.fill()
    }
    function wing(sign, spread) {
      var baseX = -0.02 * H
      var baseY = 0.04 * H + sign * 0.05 * H
      var ang = sign * (0.5 + spread)
      var reach = (0.16 + 0.12 * spread) * H
      ctx.beginPath()
      ctx.moveTo(baseX, baseY - sign * 0.045 * H)
      ctx.lineTo(baseX + Math.cos(ang) * reach, baseY + Math.sin(ang) * reach)
      ctx.lineTo(baseX - 0.07 * H, baseY + sign * 0.06 * H)
      ctx.closePath()
      ctx.fill()
    }
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rot || 0)
    ctx.scale(facing, squash)
    if (action === "slide" && !compact) {
      ctx.fillStyle = bodyInk
      ctx.beginPath()
      ctx.moveTo(-0.02 * H, -0.08 * H)
      ctx.lineTo(0.1 * H, -0.46 * H)
      ctx.lineTo(0.18 * H, -0.08 * H)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(-0.02 * H, 0.08 * H)
      ctx.lineTo(0.1 * H, 0.46 * H)
      ctx.lineTo(0.18 * H, 0.08 * H)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = beakInk
      ctx.beginPath()
      ctx.moveTo(-0.28 * H, -0.05 * H)
      ctx.lineTo(-0.28 * H, 0.03 * H)
      ctx.lineTo(-0.5 * H, -0.01 * H)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(-0.26 * H, 0.05 * H)
      ctx.lineTo(-0.26 * H, 0.13 * H)
      ctx.lineTo(-0.48 * H, 0.11 * H)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = bellyInk
      egg(-0.02 * H, 0.03 * H, 0.3 * H + rim, 0.18 * H + rim)
      ctx.fillStyle = bodyInk
      egg(-0.02 * H, 0.03 * H, 0.28 * H, 0.16 * H)
      ctx.fillStyle = bellyInk
      egg(0.03 * H, 0.06 * H, 0.16 * H, 0.09 * H)
      ctx.fillStyle = bellyInk
      egg(0.26 * H, -0.01 * H, 0.145 * H + rim * 0.6, 0.13 * H + rim * 0.6)
      ctx.fillStyle = bodyInk
      egg(0.26 * H, -0.01 * H, 0.13 * H, 0.12 * H)
      ctx.fillStyle = bellyInk
      egg(0.3 * H, -0.045 * H, 0.04 * H, 0.04 * H)
      ctx.fillStyle = pupilInk
      egg(0.318 * H, -0.045 * H, 0.018 * H, 0.018 * H)
      ctx.fillStyle = beakInk
      ctx.beginPath()
      ctx.moveTo(0.36 * H, -0.03 * H)
      ctx.lineTo(0.5 * H, 0.01 * H)
      ctx.lineTo(0.36 * H, 0.06 * H)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
      return
    }
    ctx.fillStyle = bodyInk
    if (action === "wave") {
      wing(-1, 1.2 + 0.4 * flap)
      wing(1, 0.16)
    } else if (action === "flap" || action === "fall" || action === "hop") {
      var spread = 0.3 + 0.85 * Math.abs(flap)
      wing(-1, spread)
      wing(1, spread * 0.8)
    } else if (action === "bounce") {
      wing(-1, 0.55)
      wing(1, 0.55)
    } else {
      wing(-1, 0.16)
      wing(1, 0.16)
    }
    ctx.fillStyle = beakInk
    ctx.beginPath()
    ctx.moveTo(-0.14 * H, 0.3 * H)
    ctx.lineTo(-0.03 * H, 0.3 * H)
    ctx.lineTo(-0.16 * H, 0.5 * H)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(0.04 * H, 0.31 * H)
    ctx.lineTo(0.15 * H, 0.3 * H)
    ctx.lineTo(0.18 * H, 0.5 * H)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = bellyInk
    egg(0, 0.06 * H, 0.25 * H + rim, 0.31 * H + rim)
    ctx.fillStyle = bodyInk
    egg(0, 0.06 * H, 0.23 * H, 0.29 * H)
    ctx.fillStyle = bellyInk
    egg(0.02 * H, 0.11 * H, 0.13 * H, 0.17 * H)
    ctx.fillStyle = bellyInk
    egg(0.02 * H, -0.3 * H, 0.16 * H + rim * 0.65, 0.16 * H + rim * 0.65)
    ctx.fillStyle = bodyInk
    egg(0.02 * H, -0.3 * H, 0.15 * H, 0.15 * H)
    var eyeR = (compact ? 0.058 : 0.044) * H
    ctx.fillStyle = bellyInk
    egg(0.075 * H, -0.32 * H, eyeR, eyeR)
    ctx.fillStyle = pupilInk
    egg(0.092 * H, -0.316 * H, eyeR * 0.46, eyeR * 0.46)
    ctx.fillStyle = beakInk
    ctx.beginPath()
    ctx.moveTo(0.13 * H, -0.3 * H)
    ctx.lineTo(compact ? 0.28 * H : 0.31 * H, -0.25 * H)
    ctx.lineTo(0.12 * H, -0.2 * H)
    ctx.closePath()
    ctx.fill()
    if (!compact) {
      ctx.fillStyle = beakInk
      egg(0.015 * H, -0.2 * H, 0.03 * H, 0.02 * H)
      if (action === "look") {
        ctx.strokeStyle = pupilInk
        ctx.lineWidth = Math.max(1, H * 0.035)
        ctx.lineCap = "round"
        ctx.beginPath()
        ctx.moveTo(0.03 * H, -0.39 * H)
        ctx.lineTo(0.13 * H, -0.41 * H)
        ctx.stroke()
      }
    }
    if (umbrella && !compact && (action === "umbrella" || action === "fall" || action === "flap")) {
      ctx.fillStyle = beakInk
      ctx.beginPath()
      ctx.moveTo(-0.3 * H, -0.62 * H)
      ctx.lineTo(-0.12 * H, -0.76 * H)
      ctx.lineTo(0.12 * H, -0.76 * H)
      ctx.lineTo(0.3 * H, -0.62 * H)
      ctx.lineTo(0, -0.5 * H)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = pupilInk
      ctx.lineWidth = Math.max(1, H * 0.04)
      ctx.lineCap = "round"
      ctx.beginPath()
      ctx.moveTo(0, -0.5 * H)
      ctx.lineTo(0.02 * H, -0.16 * H)
      ctx.stroke()
    }
    ctx.restore()
  }

  function paintWeatherIcon(ctx) {
    if (!ctx || !weatherMark) return
    ctx.reset()
    var w = weatherMark.width
    var h = weatherMark.height
    if (w < 2 || h < 2) return
    var ink = tone("wind")
    var alt = tone("text")
    if (!ink || ink === "transparent") ink = alt
    if (!ink || ink === "transparent") return
    ctx.strokeStyle = ink
    ctx.fillStyle = ink
    ctx.lineWidth = Math.max(1, w * 0.12)
    ctx.lineCap = "round"
    if (weatherType === "penguins") {
      paintPenguin(ctx, w * 0.5, h * 0.52, Math.max(8, h * 0.84), 0, colors || {}, null)
      return
    }
    if (weatherType === "fog") {
      ctx.strokeStyle = alt && alt !== "transparent" ? alt : ink
      for (var i = 0; i < 3; i++) {
        ctx.beginPath()
        ctx.moveTo(w * 0.14, h * (0.28 + i * 0.22))
        ctx.lineTo(w * (i === 1 ? 0.86 : 0.72), h * (0.28 + i * 0.22))
        ctx.stroke()
      }
      return
    }
    if (weatherType === "gusty") {
      ctx.beginPath()
      ctx.moveTo(w * 0.08, h * 0.34)
      ctx.lineTo(w * 0.78, h * 0.34)
      ctx.moveTo(w * 0.22, h * 0.62)
      ctx.lineTo(w * 0.92, h * 0.62)
      ctx.stroke()
      return
    }
    ctx.beginPath()
    ctx.moveTo(w * 0.3, h * 0.12)
    ctx.lineTo(w * 0.16, h * 0.55)
    ctx.moveTo(w * 0.55, h * 0.18)
    ctx.lineTo(w * 0.41, h * 0.7)
    ctx.moveTo(w * 0.8, h * 0.22)
    ctx.lineTo(w * 0.66, h * 0.84)
    ctx.stroke()
    if (weatherType === "storm") {
      ctx.fillStyle = tone("flag")
      if (!ctx.fillStyle || ctx.fillStyle === "transparent") ctx.fillStyle = ink
      ctx.beginPath()
      ctx.moveTo(w * 0.58, h * 0.06)
      ctx.lineTo(w * 0.34, h * 0.5)
      ctx.lineTo(w * 0.5, h * 0.5)
      ctx.lineTo(w * 0.36, h * 0.94)
      ctx.lineTo(w * 0.8, h * 0.38)
      ctx.lineTo(w * 0.6, h * 0.38)
      ctx.closePath()
      ctx.fill()
    }
  }

  function paintChevron(ctx, x, y, tile, gx, gy, pal) {
    var steep = Math.sqrt(gx * gx + gy * gy)
    if (!(steep >= 0.16)) return
    var dx = gx / steep
    var dy = gy / steep
    var cx = x + tile * 0.5
    var cy = y + tile * 0.5
    if (!farEnough(cx, cy, tile)) return
    var size = tile * (0.13 + 0.12 * Math.min(1, steep / 1.1))
    var px = -dy
    var py = dx
    var halo = pal.aimHalo
    var ink = pal.aim
    if (!ink) return
    function mark(width, color) {
      if (!color) return
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.lineCap = "round"
      ctx.lineJoin = "round"
      ctx.beginPath()
      ctx.moveTo(cx - dx * size * 0.15 + px * size * 0.42, cy - dy * size * 0.15 + py * size * 0.42)
      ctx.lineTo(cx + dx * size * 0.5, cy + dy * size * 0.5)
      ctx.lineTo(cx - dx * size * 0.15 - px * size * 0.42, cy - dy * size * 0.15 - py * size * 0.42)
      ctx.stroke()
    }
    mark(Math.max(2.4, tile * 0.09), halo || ink)
    mark(Math.max(1, tile * 0.045), ink)
  }

  function paintFieldWeather(ctx, tile, fieldW, fieldH) {
    if (!ctx || screenName !== "play") return
    var pal = colors || {}
    var cols = root.cols > 0 ? root.cols : 1
    var rows = root.rows > 0 ? root.rows : 1
    if (weatherType === "fog") {
      var bx = ballX * tile
      var by = ballY * tile
      var near = tile * 2.8
      var step = Math.max(6, tile * (hostName === "panel" ? 0.75 : 0.48))
      ctx.fillStyle = pal.void || tone("void")
      for (var fy = 0; fy < fieldH; fy += step) {
        for (var fx = 0; fx < fieldW; fx += step) {
          var dx = fx - bx
          var dy = fy - by
          var dist = Math.sqrt(dx * dx + dy * dy)
          if (dist < near) continue
          var cdx = fx - cupX * tile
          var cdy = fy - cupY * tile
          if (cdx * cdx + cdy * cdy < tile * tile) continue
          var alpha = (dist - near) / (tile * 7)
          if (alpha < 0.08) continue
          if (alpha > 0.36) alpha = 0.36
          ctx.globalAlpha = alpha
          ctx.fillRect(fx, fy, step + 0.5, step + 0.5)
        }
      }
      ctx.globalAlpha = 1
    }
    if (!reduceMotion && (weatherType === "rain" || weatherType === "storm")) {
      var drops = hostName === "panel" ? 10 : 28
      var ink = pal.wind || pal.waterHi || pal.aim
      var halo = pal.aimHalo || pal.shadow || ink
      var speed = tile * 4.2
      ctx.lineCap = "round"
      for (var i = 0; i < drops; i++) {
        var lane = ((i * 37 + (weatherSeed % 89)) % 100) / 100
        var x = lane * cols * tile
        var y = ((i * tile * 1.7 + simTime * speed * (0.85 + (i % 4) * 0.08)) % ((rows + 2) * tile)) - tile
        var len = tile * (0.32 + (i % 3) * 0.08)
        var x2 = x + tile * 0.14
        var y2 = y + len
        if (!farEnough((x + x2) * 0.5, (y + y2) * 0.5, tile)) continue
        ctx.strokeStyle = halo
        ctx.globalAlpha = 0.95
        ctx.lineWidth = Math.max(2, tile * 0.08)
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x2, y2)
        ctx.stroke()
        ctx.strokeStyle = ink
        ctx.lineWidth = Math.max(1, tile * 0.04)
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x2, y2)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
    if (!reduceMotion && weatherType === "storm") {
      var pulse = Math.sin(simTime * 0.37 + weatherPhase)
      if (pulse > 0.93) {
        var flash = (pulse - 0.93) / 0.07 * 0.14
        ctx.save()
        ctx.globalAlpha = flash
        ctx.fillStyle = pal.accent || pal.wind || pal.text
        ctx.fillRect(0, 0, fieldW, fieldH)
        ctx.globalCompositeOperation = "destination-out"
        ctx.globalAlpha = 1
        ctx.beginPath()
        ctx.arc(ballX * tile, ballY * tile, tile * 0.75, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(cupX * tile, cupY * tile, tile * 0.75, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    }
    if (weatherType === "penguins") {
      var flock = penguinBits || []
      var fit = hostName === "panel" ? 0.9 : 1
      var cap = hostName === "panel" ? 4 : 6
      var drawn = 0
      for (var pi = 0; pi < flock.length && drawn < cap; pi++) {
        var bird = flock[pi]
        if (!bird) continue
        var tall = bird.size > 0 ? bird.size : 1
        if (tall < 0.8) tall = 0.8
        if (tall > 1.2) tall = 1.2
        var height = tile * tall * fit
        var rad = height * 0.48
        var px = bird.x * tile
        var py = bird.y * tile
        if (!farEnough(px, py, tile, rad)) continue
        paintPenguin(ctx, px, py, height, reduceMotion ? 0 : (bird.rot || 0), pal, bird)
        drawn++
      }
    }
    if (playZoomLive && !reduceMotion && windMph >= 1.5) {
      var n = Math.round(windMph * 0.75)
      if (n < 3) n = 3
      if (n > 12) n = 12
      var ang = windAngle || 0
      var cos = Math.cos(ang)
      var sin = Math.sin(ang)
      var sx = -sin
      var sy = cos
      var ink2 = pal.wind || pal.aim
      var halo2 = pal.aimHalo || pal.shadow || ink2
      var flow = tile * (0.55 + windMph * 0.22)
      var span = (cols + rows + 6) * tile
      ctx.lineCap = "round"
      for (var s = 0; s < n; s++) {
        var lane = ((s + 0.5) / n - 0.5) * rows * tile * 0.85
        var along = ((simTime * flow + s * span / n) % span) - span * 0.5
        var cx = cols * 0.5 * tile + cos * along + sx * lane
        var cy = rows * 0.5 * tile + sin * along + sy * lane
        if (!farEnough(cx, cy, tile)) continue
        var mark = tile * (0.5 + Math.min(1.3, windMph / 10))
        var x1 = cx - cos * mark * 0.5
        var y1 = cy - sin * mark * 0.5
        var x2 = cx + cos * mark * 0.5
        var y2 = cy + sin * mark * 0.5
        ctx.globalAlpha = 0.95
        ctx.strokeStyle = halo2
        ctx.lineWidth = Math.max(2, tile * 0.09)
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
        ctx.strokeStyle = ink2
        ctx.lineWidth = Math.max(1, tile * 0.04)
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
  }

  function placeZoomWind() {
    if (!playZoomLive || !stage || stage.width < 8) return
    var bw = Math.max(96, hudText * 5.6)
    var bh = hudText + 14
    var pad = 8
    var corners = [
      [stage.width - bw - pad, pad],
      [pad, pad],
      [stage.width - bw - pad, stage.height - bh - pad],
      [pad, stage.height - bh - pad]
    ]
    var sc = layer.scale > 0 ? layer.scale : 1
    function at(wx, wy) {
      return { x: layer.x + wx * tile * sc, y: layer.y + wy * tile * sc }
    }
    var ball = at(ballX, ballY)
    var cup = at(cupX, cupY)
    var aim = at(ballX + Math.cos(aimAngle) * 2.4, ballY + Math.sin(aimAngle) * 2.4)
    var best = 0
    var bestD = -1
    for (var i = 0; i < 4; i++) {
      var cx = corners[i][0] + bw * 0.5
      var cy = corners[i][1] + bh * 0.5
      function gap(p) {
        var dx = cx - p.x
        var dy = cy - p.y
        return dx * dx + dy * dy
      }
      var d = gap(ball)
      var dCup = gap(cup)
      var dAim = gap(aim)
      if (dCup < d) d = dCup
      if (dAim < d) d = dAim
      if (d > bestD) {
        bestD = d
        best = i
      }
    }
    zoomWindX = corners[best][0]
    zoomWindY = corners[best][1]
  }

  function rebuildMenu() {
    var keep = menuIndex
    var prevIds = ""
    var oldItems = menuItems || []
    for (var ip = 0; ip < oldItems.length; ip++) prevIds += oldItems[ip].id + "\n"
    var scroll = []
    var pin = []
    if (!api || !world) {
      menuScroll = scroll
      menuPin = pin
      menuItems = []
      return
    }
    if (overlayName === "pause") {
      scroll = [
        { id: "resume", label: "Resume" },
        { id: "retry", label: "Retry hole" },
        { id: "picker", label: "Course picker" },
        { id: "mute", label: muted ? "Unmute" : "Mute" },
        { id: "shake", label: shakeOn ? "Shake off" : "Shake on" },
        { id: "window", label: "Window" },
        { id: "fullscreen", label: "Full screen" },
        { id: "panel", label: "Panel" },
        { id: "close", label: "Close" }
      ]
    } else if (overlayName === "hole") {
      scroll = [
        { id: "next", label: "Next hole" },
        { id: "retry", label: "Retry" },
        { id: "card", label: "Scorecard" },
        { id: "picker", label: "Course picker" }
      ]
    } else if (overlayName === "card" || overlayName === "help") {
      pin = [{ id: "resume", label: "Back" }]
    } else if (overlayName === "settings") {
      scroll = [
        { id: "shake", label: shakeOn ? "Shake on" : "Shake off" },
        { id: "mute", label: muted ? "Muted" : "Sound on" },
        { id: "weather", label: weatherOn ? "Weather: on" : "Weather: off" },
        { id: "launcher", label: launcherOn ? "Add to app launcher: on" : "Add to app launcher: off" },
        { id: "resume", label: "Back" }
      ]
    } else if (overlayName === "import") {
      scroll = [{ id: "clipboard", label: "Import from clipboard" }, { id: "inbox-refresh", label: "Refresh inbox" }]
      var names = inboxNames || []
      for (var i = 0; i < names.length && i < 50; i++)
        scroll.push({ id: "inbox:" + names[i], label: names[i] })
      scroll.push({ id: "resume", label: "Back" })
    } else if (overlayName === "import-ask") {
      scroll = [
        { id: "import-go", label: "Import anyway" },
        { id: "import-back", label: "Back" }
      ]
    } else if (screenName === "picker") {
      var list = api.courseList(world)
      for (var c = 0; c < list.length; c++) {
        var row = list[c]
        var best = row.best == null ? "" : ("  best " + row.best)
        scroll.push({ id: "play:" + row.id, label: row.name + "  par " + row.par + best })
      }
      if (editorHere()) {
        pin.push({ id: "new", label: "New course" })
        if (editSourceId()) pin.push({ id: "edit", label: "Edit a copy" })
      }
      pin.push({ id: "settings", label: "Settings" })
    }
    menuScroll = scroll
    menuPin = pin
    var all = []
    for (var a = 0; a < scroll.length; a++) all.push(scroll[a])
    for (var b = 0; b < pin.length; b++) all.push(pin[b])
    var nextIds = ""
    for (var iq = 0; iq < all.length; iq++) nextIds += all[iq].id + "\n"
    menuItems = all
    var same = prevIds === nextIds && all.length > 0
    menuIndex = same ? Math.min(Math.max(keep, 0), all.length - 1) : 0
    if (screenName !== "picker") {
      pickerChose = false
      pickerCourse = ""
    }
    return !same
  }

  function editorHere() {
    return allowEditor && hostName !== "panel"
  }

  function knownCourse(id) {
    if (!api || !world || !id) return false
    var list = api.courseList(world)
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return true
    }
    return false
  }

  // Highlighted course, else the loaded course, else the last course.
  function editSourceId() {
    if (pickerChose && knownCourse(pickerCourse)) return pickerCourse
    if (knownCourse(courseId)) return courseId
    var last = world && world.settings ? world.settings.lastCourse : ""
    if (knownCourse(last)) return last
    if (!api || !world) return ""
    var list = api.courseList(world)
    if (list.length) return list[0].id
    return ""
  }

  function pull() {
    if (!api || !world) return
    world.reduceMotion = root.reduceMotion
    api.tick(world, 0.016)
    var summary = api.summary(world)
    var hole = api.holeAt(world)
    screenName = summary.screen
    overlayName = summary.overlay
    courseName = summary.courseName
    courseId = summary.courseId
    holeName = summary.holeName
    authorName = summary.author
    statusLine = summary.status
    messageLine = summary.message
    holeWord = summary.holeWord
    windLabel = summary.windText
    lieLabel = summary.lie
    toolName = summary.tool
    holeNumber = summary.holeIndex + 1
    holeCount = summary.holeCount
    par = summary.par
    strokes = summary.strokes
    roundStrokes = summary.roundStrokes
    roundRel = summary.roundRel
    aimAngle = summary.aimAngle
    aimPower = summary.aimPower
    terrainOn = summary.terrain
    muted = summary.muted
    shakeOn = summary.shake
    launcherOn = !!summary.launcher
    weatherOn = summary.weatherOn !== false
    weatherType = summary.weather || "clear"
    weatherLabel = summary.weatherLabel || ""
    weatherPhase = summary.weatherPhase || 0
    weatherSeed = summary.weatherSeed || 0
    simTime = summary.simTime || 0
    customCourse = summary.custom
    phaseName = summary.phase
    windAngle = summary.windAngle
    windMph = summary.windMph
    holeObj = hole
    if (hole) {
      cols = hole.cols
      rows = hole.rows
      cupX = hole.cup.x
      cupY = hole.cup.y
      if (hole.tee) {
        teeX = hole.tee.x
        teeY = hole.tee.y
      }
      ornamentMill = hole.ornament === "mill"
    }
    holeSummary = strokes + " strokes, par " + par + (holeWord ? ", " + holeWord : "")
    if (world.sim && world.sim.ball) {
      ballX = world.sim.ball.x
      ballY = world.sim.ball.y
    }
    aimActive = !!(world.aim && world.aim.active)
    trauma = world.trauma || 0
    sinkT = world.sinkT || 0
    importLine = summary.importError || ""
    if (world.editor) {
      cursorC = world.editor.cursorC || 0
      cursorR = world.editor.cursorR || 0
    }
    if (world.inspect) {
      inspectX = world.inspect.x
      inspectY = world.inspect.y
      inspectZoom = world.inspect.zoom || 1
    }
    var nextBits = []
    var parts = world.particles || []
    for (var i = 0; i < parts.length && i < 48; i++) nextBits.push(parts[i])
    bits = nextBits
    var pens = []
    var srcP = world.penguins || []
    var penLimit = hostName === "panel" ? 4 : 6
    for (var pi = 0; pi < srcP.length && pi < penLimit; pi++) pens.push(srcP[pi])
    penguinBits = pens
    var editRev = screenName === "editor" ? (world.revision || 0) : 0
    var holeId = hole && hole.id ? hole.id : ""
    var key = [courseId, holeId, cols, rows, editRev, tone("void"), tone("turf"), width, height, terrainOn ? "terrain" : (playZoomLive ? "zoom" : "flat")].join("|")
    if (key !== paintKey) {
      paintKey = key
      canvas.requestPaint()
      if (flagMark) flagMark.requestPaint()
    }
    if (fx) fx.requestPaint()
    if (hudFlag) hudFlag.requestPaint()
    if (windMark) windMark.requestPaint()
    if (weatherMark) weatherMark.requestPaint()
    if (zoomWindMark) zoomWindMark.requestPaint()
    if (playZoomLive) placeZoomWind()
    var sig = screenName + "/" + overlayName + "/" + courseId + "/" + (inboxNames ? inboxNames.length : 0)
    sig += launcherOn ? "/launcher" : "/no-launcher"
    sig += weatherOn ? "/wx" : "/nowx"
    if (screenName === "picker" && api.courseList)
      sig += "/" + api.courseList(world).length
    if (sig !== menuSig) {
      menuSig = sig
      var jumped = rebuildMenu()
      helpBody = helpFor(screenName, overlayName)
      cardBody = cardFor()
      if (menuItems.length) {
        if (jumped) Qt.callLater(function() { Qt.callLater(root.focusFirst) })
        else Qt.callLater(function() { root.focusMenuIndex(root.menuIndex, false) })
      } else if (active) Qt.callLater(function() { root.armFocus(true) })
    }
    var asked = api.takeSurfaceRequest(world)
    if (asked) surfaceRequested(asked)
    if (api.takeLauncherRequest) {
      var launch = api.takeLauncherRequest(world)
      if (launch === "on" || launch === "off") launcherRequested(launch)
    }
    if (active && playZoomOn && hostName !== "panel" && screenName === "play") {
      playPointerQuiet += 16
      refreshPlayCamera(false)
    }
  }

  function notePointer(x, y) {
    if (Math.abs(x - playPointerX) > 0.5 || Math.abs(y - playPointerY) > 0.5)
      playPointerQuiet = 0
    playPointerX = x
    playPointerY = y
    playPointerIn = true
  }

  function playAimTarget() {
    var tx = ballX * tile
    var ty = ballY * tile
    if (phaseName !== "aim") return { x: tx, y: ty }
    var followMouse = playPointerIn && playPointerQuiet < 420 && !playDragging
    if (followMouse) {
      var s = playZoom > 0 ? playZoom : 1
      return {
        x: (playPointerX - playLayerX) / s,
        y: (playPointerY - playLayerY) / s
      }
    }
    var reach = tile * (2.4 + Math.max(0, Math.min(1, aimPower)) * 3.5)
    return {
      x: tx + Math.cos(aimAngle) * reach,
      y: ty + Math.sin(aimAngle) * reach
    }
  }

  function syncPlayLayer() {
    if (!playZoomLive || stage.width < 1 || stage.height < 1) return
    var origin = LayoutJs.OmaLayout.layerOrigin(
      stage.width, stage.height, cols * tile, rows * tile, playZoom, playCamX, playCamY)
    playLayerX = origin.x
    playLayerY = origin.y
    playCamX = origin.camX
    playCamY = origin.camY
  }

  function refreshPlayCamera(snap) {
    if (!playZoomOn || hostName === "panel" || screenName !== "play") return
    var target = playAimTarget()
    if (snap) {
      playCamX = target.x
      playCamY = target.y
    } else if (!playDragging) {
      var k = 1 - Math.exp(-0.016 / 0.13)
      playCamX += (target.x - playCamX) * k
      playCamY += (target.y - playCamY) * k
    }
    syncPlayLayer()
  }

  function snapPlayCamera(camX, camY) {
    playCamX = camX
    playCamY = camY
    syncPlayLayer()
  }

  function stepPlayZoom(delta) {
    playZoom = LayoutJs.OmaLayout.stepZoom(playZoom, delta)
  }

  function aimDelta(stageX, stageY) {
    return LayoutJs.OmaLayout.aimDelta(stageX, stageY, layer.x, layer.y, layer.scale, ballX, ballY, tile)
  }

  function layerFrame() {
    return { x: layer.x, y: layer.y, scale: layer.scale, w: layer.width, h: layer.height }
  }

  function stageFrame() {
    return { w: stage.width, h: stage.height }
  }

  onPlayZoomOnChanged: if (playZoomOn) refreshPlayCamera(true)
  onPlayZoomChanged: if (playZoomLive) syncPlayLayer()
  onWidthChanged: if (playZoomLive) syncPlayLayer()
  onHeightChanged: if (playZoomLive) syncPlayLayer()

  function helpFor(screen, overlay) {
    if (overlay === "settings")
      return "Settings\nEnter toggles the focused row. Esc goes back.\nWeather is on until you turn it off. Off plays every hole in the clear.\nAdd to app launcher is off until you turn it on.\nThe launcher opens the game only while the Omarchy shell is running."
    if (overlay === "import")
      return "Import\nEnter activates the focused row.\nEsc closes this list."
    if (screen === "editor")
      return "Editor\nArrows or WASD move the cursor. Shift moves four tiles.\n[ and ] cycle tools. Space or Enter paints.\n+ and - or Page Up and Page Down change height.\nCtrl+Z undoes. Ctrl+Shift+Z redoes.\nTab and Shift+Tab move through the name fields and the toolbar.\nReturn commits a name and moves on. Esc leaves a field for the map.\nDone leaves the editor. Esc closes the surface when no field is focused."
    if (screen === "picker")
      return "Courses\nArrows move. Enter plays the focused course.\nEdit a copy uses the highlighted course, or the last course.\nF cycles panel, window, and full screen.\nCtrl+1 panel, Ctrl+2 window, Ctrl+3 full screen."
    return "Play\nDrag back from the ball and release to putt.\nLeft and Right, or A and D, rotate aim. Shift is fine.\nUp and Down, or W and S, nudge power.\nSpace charges. Hold Space to add more. Enter putts.\nThe aim mark shows the direction before you charge.\nR retries. N or Enter on the card goes to the next hole.\nT terrain view. Arrows pan. + and - zoom the terrain.\nZ zooms the playfield in the window and full screen. The panel has no zoom.\n+ and - or the wheel change that zoom, from 1.5x to 3x.\nZoomed play shows the slope, downhill marks, and the wind on the green.\nThe view follows the pointer. With the pointer still, it follows the ball.\nM mutes. P pauses.\nEsc leaves zoom, then closes the top overlay, then the surface.\n? or F1 is this list.\nF cycles surfaces. Ctrl+1, Ctrl+2, Ctrl+3 pick one.\nE edits. The panel cannot edit."
  }

  function cardFor() {
    if (!world || !world.course) return ""
    var lines = []
    var scores = world.scores || []
    var holes = world.course.holes || []
    for (var i = 0; i < holes.length; i++) {
      var got = scores[i] == null ? "-" : String(scores[i])
      lines.push((i + 1) + "  " + holes[i].name + "  par " + holes[i].par + "  " + got)
    }
    return lines.join("\n")
  }

  function act(id) {
    if (!api || !world) return
    if (id === "resume") api.closeOverlay(world)
    else if (id === "retry") api.restartHole(world)
    else if (id === "next") api.advance(world)
    else if (id === "picker") api.quitRound(world)
    else if (id === "mute") api.toggleMute(world)
    else if (id === "shake") api.toggleShake(world)
    else if (id === "weather") api.toggleWeather(world)
    else if (id === "launcher") api.toggleLauncher(world)
    else if (id === "card") api.setOverlay(world, "card")
    else if (id === "window") surfaceRequested("window")
    else if (id === "fullscreen") surfaceRequested("fullscreen")
    else if (id === "panel") surfaceRequested("panel")
    else if (id === "close") closeRequested()
    else if (id === "new") api.openEditorNew(world)
    else if (id === "edit") {
      var src = editSourceId()
      if (src) api.editCopy(world, src)
    }
    else if (id === "settings") api.setOverlay(world, "settings")
    else if (id === "import-go") { if (api.confirmImport) api.confirmImport(world) }
    else if (id === "import-back") { if (api.cancelImport) api.cancelImport(world) }
    else if (id === "clipboard") clipboardRequested()
    else if (id === "inbox-refresh") inboxRefresh()
    else if (id.indexOf("inbox:") === 0) inboxRequested(id.substring(6))
    else if (id.indexOf("play:") === 0) api.startId(world, id.substring(5))
    menuSig = ""
    pull()
  }

  function focusables() {
    var items = []
    var seen = []
    function walk(node) {
      if (!node || seen.length > 500) return
      for (var s = 0; s < seen.length; s++) if (seen[s] === node) return
      seen.push(node)
      var kids = node.children || []
      for (var i = 0; i < kids.length; i++) {
        var child = kids[i]
        if (!child || child.visible === false) continue
        if (child.objectName === "focus" || child.objectName === "line") items.push(child)
        walk(child)
      }
      if (node.contentItem && node.contentItem !== node) walk(node.contentItem)
    }
    walk(root)
    return items
  }

  function controlFocused() {
    var items = focusables()
    for (var i = 0; i < items.length; i++) if (items[i].activeFocus) return items[i]
    return null
  }

  function moveFocus(dir) {
    var items = focusables()
    if (!items.length) return false
    var idx = -1
    for (var i = 0; i < items.length; i++) if (items[i].activeFocus) idx = i
    if (idx < 0) return false
    var next = items[(idx + dir + items.length) % items.length]
    next.forceActiveFocus()
    return true
  }

  function menuTotal() {
    return (menuScroll ? menuScroll.length : 0) + (menuPin ? menuPin.length : 0)
  }

  function focusMenuIndex(index, remember) {
    var scrollN = menuScroll ? menuScroll.length : 0
    var total = menuTotal()
    if (total < 1) return
    if (index < 0) index = 0
    if (index >= total) index = total - 1
    menuIndex = index
    if (remember && screenName === "picker" && index < scrollN && menuScroll && menuScroll[index]) {
      var picked = menuScroll[index].id
      if (picked && picked.indexOf("play:") === 0) pickerCourse = picked.substring(5)
    }
    if (index < scrollN) {
      if (menuList) menuList.positionViewAtIndex(index, ListView.Contain)
      var row = menuList ? menuList.itemAtIndex(index) : null
      if (row) row.forceActiveFocus()
      else Qt.callLater(function() {
        if (!menuList || root.menuIndex !== index) return
        var later = menuList.itemAtIndex(index)
        if (later) later.forceActiveFocus()
      })
      return
    }
    if (pinRep) {
      var pin = pinRep.itemAt(index - scrollN)
      if (pin) pin.forceActiveFocus()
    }
  }

  function focusMenuStep(dir) {
    var total = menuTotal()
    if (total < 1) return
    var idx = menuIndex
    var held = controlFocused()
    if (held && typeof held.menuPos === "number" && held.menuPos >= 0) idx = held.menuPos
    if (idx < 0) idx = 0
    else idx += dir
    if (idx < 0) idx = 0
    if (idx >= total) idx = total - 1
    if (screenName === "picker") pickerChose = true
    focusMenuIndex(idx, true)
  }

  function activateMenu() {
    var held = controlFocused()
    if (held && held.menuId) {
      act(held.menuId)
      return
    }
    var all = menuItems || []
    if (menuIndex >= 0 && menuIndex < all.length && all[menuIndex]) act(all[menuIndex].id)
  }

  function focusFirst() {
    if (!showMenu) return
    focusMenuIndex(0, false)
  }

  function stepEditorFocus(dir) {
    var items = focusables()
    if (!items.length) return false
    var idx = -1
    for (var i = 0; i < items.length; i++) if (items[i].activeFocus) idx = i
    var next
    if (idx < 0) next = dir < 0 ? items[items.length - 1] : items[0]
    else next = items[(idx + dir + items.length) % items.length]
    if (next) next.forceActiveFocus()
    return true
  }

  function editorBlocked() {
    if (!world) return
    world.status = "The editor is in the window and full screen."
    world.revision = (world.revision || 0) + 1
  }

  function handleKey(event) {
    if (!api || !world) {
      if (event.key === Qt.Key_Escape) { closeRequested(); event.accepted = true }
      return
    }
    var ctrl = (event.modifiers & Qt.ControlModifier) !== 0
    var shift = (event.modifiers & Qt.ShiftModifier) !== 0
    if (ctrl && event.key === Qt.Key_1) { surfaceRequested("panel"); event.accepted = true; return }
    if (ctrl && event.key === Qt.Key_2) { surfaceRequested("window"); event.accepted = true; return }
    if (ctrl && event.key === Qt.Key_3) { surfaceRequested("fullscreen"); event.accepted = true; return }
    var held = controlFocused()
    var arrows = event.key === Qt.Key_Left || event.key === Qt.Key_Right || event.key === Qt.Key_Up || event.key === Qt.Key_Down
    var wasd = event.key === Qt.Key_A || event.key === Qt.Key_D || event.key === Qt.Key_W || event.key === Qt.Key_S
    var playing = screenName === "play" && !overlayName && !terrainOn
    if (!showMenu && !playing && held && held.objectName === "focus" && (arrows || wasd)) {
      var dir = (event.key === Qt.Key_Left || event.key === Qt.Key_Up || event.key === Qt.Key_A || event.key === Qt.Key_W) ? -1 : 1
      moveFocus(dir)
      event.accepted = true
      return
    }
    if (held && held.objectName === "line" && (event.key === Qt.Key_Up || event.key === Qt.Key_Down)) {
      moveFocus(event.key === Qt.Key_Up ? -1 : 1)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_F1 || event.key === Qt.Key_Question || event.text === "?") {
      api.setOverlay(world, overlayName === "help" ? "" : "help")
      event.accepted = true
      menuSig = ""
      return
    }
    if (event.key === Qt.Key_M && !ctrl) {
      api.toggleMute(world)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_F && !ctrl) {
      var order = ["panel", "window", "fullscreen"]
      var at = order.indexOf(hostName)
      if (at < 0) at = 0
      surfaceRequested(order[(at + 1) % 3])
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Escape) {
      var lineNow = controlFocused()
      if (lineNow && lineNow.objectName === "line" && lineNow.activeFocus && lineNow.onKey) {
        lineNow.onKey(event)
        return
      }
      if (hostName !== "panel" && playZoomOn && screenName === "play") {
        playZoomOn = false
        event.accepted = true
        menuSig = ""
        return
      }
      if (overlayName) api.closeOverlay(world)
      else closeRequested()
      event.accepted = true
      menuSig = ""
      return
    }
    if (event.key === Qt.Key_P && !ctrl) {
      if (overlayName === "pause") api.closeOverlay(world)
      else if (!overlayName && screenName === "play") api.setOverlay(world, "pause")
      event.accepted = true
      menuSig = ""
      return
    }
    if (overlayName === "hole" && (event.key === Qt.Key_N || event.key === Qt.Key_Return || event.key === Qt.Key_Enter)) {
      api.advance(world)
      event.accepted = true
      menuSig = ""
      return
    }
    if (showMenu) {
      var menuUp = event.key === Qt.Key_Up || event.key === Qt.Key_W
      var menuDown = event.key === Qt.Key_Down || event.key === Qt.Key_S
      if ((overlayName === "help" || overlayName === "card") && (menuUp || menuDown)
          && infoFlick && infoFlick.contentHeight > infoFlick.height + 4) {
        var delta = (menuDown ? 1 : -1) * Math.max(24, infoFlick.height * 0.35)
        var maxY = Math.max(0, infoFlick.contentHeight - infoFlick.height)
        infoFlick.contentY = Math.max(0, Math.min(maxY, infoFlick.contentY + delta))
        event.accepted = true
        return
      }
      if (menuUp || menuDown) {
        focusMenuStep(menuUp ? -1 : 1)
        event.accepted = true
        return
      }
      if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space) {
        activateMenu()
        event.accepted = true
        return
      }
    }
    if (overlayName) return
    if (event.key === Qt.Key_E && !ctrl) {
      if (!editorHere()) editorBlocked()
      else if (screenName === "picker") {
        var src = editSourceId()
        if (src) api.editCopy(world, src)
      } else if (screenName !== "editor") {
        if (courseId) api.editCopy(world, courseId)
        else api.openEditorNew(world)
      }
      event.accepted = true
      menuSig = ""
      return
    }
    if (screenName === "editor" && allowEditor) {
      var heldEdit = controlFocused()
      if (event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab) {
        stepEditorFocus((event.key === Qt.Key_Backtab || shift) ? -1 : 1)
        event.accepted = true
        return
      }
      if (heldEdit && heldEdit.objectName === "line" && heldEdit.onKey) {
        heldEdit.onKey(event)
        return
      }
      if (heldEdit && heldEdit.objectName === "focus" && heldEdit.onKey
          && (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space)) {
        heldEdit.onKey(event)
        return
      }
      var step = shift ? 4 : 1
      if (event.key === Qt.Key_Left || event.key === Qt.Key_A) api.editorMove(world, -step, 0)
      else if (event.key === Qt.Key_Right || event.key === Qt.Key_D) api.editorMove(world, step, 0)
      else if (event.key === Qt.Key_Up || event.key === Qt.Key_W) api.editorMove(world, 0, -step)
      else if (event.key === Qt.Key_Down || event.key === Qt.Key_S) api.editorMove(world, 0, step)
      else if (event.key === Qt.Key_BracketLeft) api.cycleTool(world, -1)
      else if (event.key === Qt.Key_BracketRight) api.cycleTool(world, 1)
      else if (!event.isAutoRepeat && (event.key === Qt.Key_Space || event.key === Qt.Key_Return || event.key === Qt.Key_Enter)) api.editorPaint(world)
      else if (event.key === Qt.Key_Plus || event.key === Qt.Key_Equal || event.key === Qt.Key_PageUp) api.editorHeight(world, 1)
      else if (event.key === Qt.Key_Minus || event.key === Qt.Key_PageDown) api.editorHeight(world, -1)
      else if (ctrl && shift && event.key === Qt.Key_Z) api.redoEdit(world)
      else if (ctrl && event.key === Qt.Key_Z) api.undoEdit(world)
      else return
      event.accepted = true
      return
    }
    if (screenName !== "play") return
    if (event.key === Qt.Key_Z && !ctrl && !event.isAutoRepeat && hostName !== "panel") {
      playZoomOn = !playZoomOn
      event.accepted = true
      return
    }
    if (terrainOn) {
      var pan = shift ? 0.25 : 0.6
      if (event.key === Qt.Key_Left || event.key === Qt.Key_A) api.panInspect(world, -pan, 0)
      else if (event.key === Qt.Key_Right || event.key === Qt.Key_D) api.panInspect(world, pan, 0)
      else if (event.key === Qt.Key_Up || event.key === Qt.Key_W) api.panInspect(world, 0, -pan)
      else if (event.key === Qt.Key_Down || event.key === Qt.Key_S) api.panInspect(world, 0, pan)
      else if (event.key === Qt.Key_Plus || event.key === Qt.Key_Equal) api.zoomInspect(world, 1.1)
      else if (event.key === Qt.Key_Minus) api.zoomInspect(world, 0.9)
      else if (event.key === Qt.Key_T) api.toggleTerrain(world)
      else return
      event.accepted = true
      return
    }
    if (playZoomOn && hostName !== "panel") {
      if (event.key === Qt.Key_Plus || event.key === Qt.Key_Equal) {
        stepPlayZoom(LayoutJs.OmaLayout.ZOOM_STEP)
        event.accepted = true
        return
      }
      if (event.key === Qt.Key_Minus) {
        stepPlayZoom(-LayoutJs.OmaLayout.ZOOM_STEP)
        event.accepted = true
        return
      }
    }
    var aimStep = shift ? 0.03 : 0.08
    var powerStep = shift ? 0.015 : 0.05
    if (event.key === Qt.Key_Left || event.key === Qt.Key_A) api.nudgeAim(world, -aimStep)
    else if (event.key === Qt.Key_Right || event.key === Qt.Key_D) api.nudgeAim(world, aimStep)
    else if (event.key === Qt.Key_Up || event.key === Qt.Key_W) api.nudgePower(world, powerStep)
    else if (event.key === Qt.Key_Down || event.key === Qt.Key_S) api.nudgePower(world, -powerStep)
    else if (event.key === Qt.Key_Space && !event.isAutoRepeat) api.setCharging(world, true)
    else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) api.shoot(world)
    else if (event.key === Qt.Key_R) api.restartHole(world)
    else if (event.key === Qt.Key_N) api.advance(world)
    else if (event.key === Qt.Key_T) api.toggleTerrain(world)
    else return
    event.accepted = true
  }

  Keys.onPressed: function(event) { root.handleKey(event) }
  Keys.onReleased: function(event) {
    if (event.isAutoRepeat) return
    if (event.key === Qt.Key_Space && api && world) api.setCharging(world, false)
  }

  Timer {
    interval: 16
    repeat: true
    running: root.active && root.world && root.api
    onTriggered: root.pull()
  }

  Timer {
    id: focusKick
    interval: 50
    repeat: true
    onTriggered: {
      root.focusTries += 1
      if (!root.active || root.focusTries > 20) {
        stop()
        return
      }
      if (root.activeFocus) {
        stop()
        return
      }
      var held = root.controlFocused()
      if (held && held.visible !== false) {
        stop()
        return
      }
      root.forceActiveFocus()
    }
  }

  Rectangle {
    anchors.fill: parent
    color: root.tone("void", "black")
  }

  Text {
    id: title
    visible: root.screenName === "editor"
    x: 8
    y: 6
    width: parent.width - 16
    text: root.courseName + "   " + root.holeNumber + "/" + root.holeCount + "  " + root.holeName
    color: root.tone("text")
    font.family: root.fontFamily
    font.pixelSize: Math.max(14, Math.min(18, root.hudText))
    elide: Text.ElideRight
    textFormat: Text.PlainText
  }

  Item {
    id: hud
    visible: root.screenName === "play"
    anchors.left: parent.left
    anchors.right: parent.right
    anchors.top: parent.top
    anchors.leftMargin: 10
    anchors.rightMargin: 10
    height: root.topBar
    clip: true

    Row {
      anchors.fill: parent
      spacing: 4

      Item {
        width: Math.max(0, (parent.width - 8) * (root.weatherLabel !== "" ? 0.34 : 0.40))
        height: parent.height
        clip: true
        Row {
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          spacing: root.hostName === "panel" ? 4 : 8
          Canvas {
            id: hudFlag
            width: root.hudText
            height: root.hudText
            anchors.verticalCenter: parent.verticalCenter
            onPaint: {
              var ctx = getContext("2d")
              if (!ctx) return
              ctx.reset()
              var pole = root.tone("pole")
              var flag = root.tone("flag")
              if (!pole || !flag) return
              ctx.fillStyle = pole
              ctx.fillRect(width * 0.16, height * 0.08, Math.max(2, width * 0.12), height * 0.84)
              ctx.fillStyle = flag
              ctx.beginPath()
              ctx.moveTo(width * 0.26, height * 0.08)
              ctx.lineTo(width * 0.92, height * 0.30)
              ctx.lineTo(width * 0.26, height * 0.52)
              ctx.fill()
            }
            onWidthChanged: requestPaint()
            Component.onCompleted: requestPaint()
          }
          Text {
            text: root.holeNumber
            color: root.tone("text")
            font.family: root.fontFamily
            font.pixelSize: root.hudText
            font.bold: true
            textFormat: Text.PlainText
            anchors.verticalCenter: parent.verticalCenter
          }
          Text {
            text: "par " + root.par
            color: root.tone("textDim")
            font.family: root.fontFamily
            font.pixelSize: Math.max(12, Math.round(root.hudText * 0.62))
            textFormat: Text.PlainText
            anchors.verticalCenter: parent.verticalCenter
          }
          Text {
            visible: root.muted
            text: "Muted"
            color: root.tone("textDim")
            font.family: root.fontFamily
            font.pixelSize: Math.max(11, Math.round(root.hudText * 0.55))
            textFormat: Text.PlainText
            anchors.verticalCenter: parent.verticalCenter
          }
        }
      }

      Item {
        width: Math.max(0, (parent.width - 8) * (root.weatherLabel !== "" ? 0.22 : 0.28))
        height: parent.height
        clip: true
        Row {
          anchors.horizontalCenter: parent.horizontalCenter
          anchors.verticalCenter: parent.verticalCenter
          spacing: root.hostName === "panel" ? 4 : 8
          Rectangle {
            width: Math.max(12, root.hudText * 0.72)
            height: width
            radius: width / 2
            color: root.tone("ball")
            border.width: 2
            border.color: root.tone("ballRing")
            anchors.verticalCenter: parent.verticalCenter
          }
          Text {
            text: root.strokes + " / " + root.par
            color: root.tone("text")
            font.family: root.fontFamily
            font.pixelSize: root.hudText
            font.bold: true
            textFormat: Text.PlainText
            anchors.verticalCenter: parent.verticalCenter
          }
        }
      }

      Item {
        id: windSlot
        width: Math.max(0, (parent.width - 8) * (root.weatherLabel !== "" ? 0.44 : 0.32))
        height: parent.height
        clip: true
        Row {
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter
          spacing: root.hostName === "panel" ? 4 : 8
          Canvas {
            id: weatherMark
            visible: root.weatherLabel !== ""
            width: visible ? root.hudText : 0
            height: root.hudText
            anchors.verticalCenter: parent.verticalCenter
            onPaint: root.paintWeatherIcon(getContext("2d"))
            onWidthChanged: requestPaint()
            onVisibleChanged: requestPaint()
            Component.onCompleted: requestPaint()
          }
          Text {
            visible: root.weatherLabel !== ""
            text: root.weatherLabel
            color: root.tone("text")
            font.family: root.fontFamily
            font.pixelSize: Math.max(11, Math.round(root.hudText * 0.72))
            font.bold: true
            textFormat: Text.PlainText
            elide: Text.ElideRight
            width: visible ? Math.max(36, windSlot.width * 0.46) : 0
            anchors.verticalCenter: parent.verticalCenter
          }
          Canvas {
            id: windMark
            width: root.hudText
            height: root.hudText
            rotation: root.windAngle * 180 / Math.PI
            anchors.verticalCenter: parent.verticalCenter
            onPaint: {
              var ctx = getContext("2d")
              if (!ctx) return
              ctx.reset()
              var ink = root.tone("wind")
              if (!ink) return
              ctx.fillStyle = ink
              ctx.beginPath()
              ctx.moveTo(width * 0.92, height * 0.5)
              ctx.lineTo(width * 0.48, height * 0.12)
              ctx.lineTo(width * 0.48, height * 0.34)
              ctx.lineTo(width * 0.1, height * 0.34)
              ctx.lineTo(width * 0.1, height * 0.66)
              ctx.lineTo(width * 0.48, height * 0.66)
              ctx.lineTo(width * 0.48, height * 0.88)
              ctx.closePath()
              ctx.fill()
            }
            onWidthChanged: requestPaint()
            onRotationChanged: requestPaint()
            Component.onCompleted: requestPaint()
          }
          Text {
            text: root.windMph < 1 ? "Calm" : (Math.round(root.windMph) + " mph")
            color: root.tone("text")
            font.family: root.fontFamily
            font.pixelSize: root.hudText
            font.bold: true
            textFormat: Text.PlainText
            elide: Text.ElideRight
            width: {
              var used = root.hudText + 16
              if (root.weatherLabel !== "")
                used += root.hudText + Math.max(36, windSlot.width * 0.46) + 8
              return Math.max(28, windSlot.width - used)
            }
            anchors.verticalCenter: parent.verticalCenter
          }
        }
      }
    }
  }

  Item {
    id: stage
    x: 4
    y: root.topBar
    width: parent.width - 8
    height: parent.height - root.topBar - root.bottomBar
    clip: true

    Item {
      id: layer
      width: root.cols * root.tile
      height: root.rows * root.tile
      transformOrigin: Item.TopLeft
      // Terrain inspect wins while it is open. Play zoom comes back when it closes.
      scale: root.terrainOn ? root.inspectZoom : (root.playZoomLive ? root.playZoom : 1)
      x: {
        if (root.terrainOn)
          return stage.width / 2 - root.inspectX * root.tile * scale
        if (root.playZoomLive) return root.playLayerX
        var shake = root.shakeOn ? Math.sin(root.trauma * 40) * 5 * root.trauma : 0
        return (stage.width - width) / 2 + shake
      }
      y: root.terrainOn
         ? stage.height / 2 - root.inspectY * root.tile * scale
         : (root.playZoomLive ? root.playLayerY : (stage.height - height) / 2)

      Canvas {
        id: canvas
        anchors.fill: parent
        onPaint: {
          var ctx = getContext("2d")
          if (!ctx) return
          ctx.reset()
          var hole = root.holeObj
          var tile = root.tile
          var pal = root.colors || {}
          if (pal.void) {
            ctx.fillStyle = pal.void
            ctx.fillRect(0, 0, width, height)
          }
          if (!hole || !hole.surfaces) return
          var shade = PaletteJs.OmaPalette.shade
          var cols = hole.cols
          var rows = hole.rows
          function heightAt(col, row) {
            if (!hole.heights || col < 0 || row < 0 || col >= cols || row >= rows) return 0
            var hv = hole.heights[row * cols + col]
            return hv || 0
          }
          var hMin = 0
          var hMax = 0
          var haveH = false
          if (hole.heights) {
            for (var hi = 0; hi < hole.heights.length; hi++) {
              var sample = hole.heights[hi] || 0
              if (!haveH) { hMin = sample; hMax = sample; haveH = true }
              else {
                if (sample < hMin) hMin = sample
                if (sample > hMax) hMax = sample
              }
            }
          }
          var hSpan = Math.max(0.2, hMax - hMin)
          for (var r = 0; r < rows; r++) {
            for (var c = 0; c < cols; c++) {
              var surf = hole.surfaces[r * cols + c]
              var h = heightAt(c, r)
              var base = pal.rough
              var alt = base
              if (surf === "green") {
                base = pal.turf
                alt = pal.turfAlt || base
              } else if (surf === "fairway") {
                base = pal.fairway
                alt = pal.fairwayAlt || base
              } else if (surf === "sand") {
                base = pal.sand
                alt = base
              } else if (surf === "water") {
                base = pal.water
                alt = base
              } else if (surf === "wall") {
                base = pal.wall
                alt = base
              } else if (surf === "void") {
                base = pal.void
                alt = base
              }
              var color = ((c + r) % 2 === 0) ? base : alt
              if (!color) continue
              var lift = haveH ? ((h - hMin) / hSpan - 0.5) * (root.terrainOn ? 10 : (root.playZoomLive ? 7 : 4)) : 0
              try { color = shade(color, lift) } catch (e) {}
              var x = c * tile
              var y = r * tile
              ctx.fillStyle = color
              ctx.fillRect(x, y, tile + 0.5, tile + 0.5)
              // Downhill edge is darker, uphill edge is lighter. Terrain view
              // uses a wider band plus contour lines so the slope reads clearly.
              var west = h - heightAt(c - 1, r)
              var north = h - heightAt(c, r - 1)
              var mag = root.terrainOn ? 3.2 : (root.playZoomLive ? 2.15 : 1.3)
              var strip = Math.max(2, tile * (root.terrainOn ? 0.34 : (root.playZoomLive ? 0.28 : 0.22)))
              function edge(delta, x0, y0, w0, h0) {
                if (delta > 0.03) {
                  try { ctx.fillStyle = shade(color, -mag) } catch (e4) { return }
                  ctx.fillRect(x0, y0, w0, h0)
                } else if (delta < -0.03) {
                  try { ctx.fillStyle = shade(color, mag * 0.65) } catch (e5) { return }
                  ctx.fillRect(x0, y0, w0, h0)
                }
              }
              edge(west, x, y, strip, tile + 0.5)
              edge(north, x, y, tile + 0.5, strip)
              if (root.terrainOn || root.playZoomLive) {
                var step = root.terrainOn ? 0.35 : 0.55
                var band = Math.floor((h - hMin) / step)
                var bandE = Math.floor((heightAt(c + 1, r) - hMin) / step)
                var bandS = Math.floor((heightAt(c, r + 1) - hMin) / step)
                var depth = root.terrainOn ? -6 : -3.4
                try { ctx.strokeStyle = shade(color, depth) } catch (e6) { ctx.strokeStyle = pal.shadow || color }
                ctx.lineWidth = Math.max(1, tile * (root.terrainOn ? 0.07 : 0.04))
                ctx.beginPath()
                if (band !== bandE) {
                  ctx.moveTo(x + tile, y)
                  ctx.lineTo(x + tile, y + tile)
                }
                if (band !== bandS) {
                  ctx.moveTo(x, y + tile)
                  ctx.lineTo(x + tile, y + tile)
                }
                ctx.stroke()
              }
              if (root.playZoomLive && surf !== "void" && surf !== "wall" && surf !== "water" && ((c * 3 + r * 5) % 4) === 0) {
                var hL = heightAt(c - 1, r)
                var hR = heightAt(c + 1, r)
                var hU = heightAt(c, r - 1)
                var hD = heightAt(c, r + 1)
                root.paintChevron(ctx, x, y, tile, hL - hR, hU - hD, pal)
              }
              if (surf === "sand" && pal.sand) {
                var rake = pal.shadow || color
                try { rake = shade(pal.sand, h - 1.2) } catch (e2) {}
                ctx.strokeStyle = rake
                ctx.lineWidth = 1
                ctx.beginPath()
                for (var k = 1; k <= 3; k++) {
                  var yy = y + (tile * k) / 4
                  ctx.moveTo(x + 2, yy)
                  ctx.lineTo(x + tile - 2, yy)
                }
                ctx.stroke()
              } else if (surf === "water" && pal.waterHi) {
                ctx.strokeStyle = pal.waterHi
                ctx.beginPath()
                ctx.arc(x + tile * 0.45, y + tile * 0.42, Math.max(1, tile * 0.18), 0, Math.PI)
                ctx.stroke()
              } else if (surf === "wall" && pal.wallSide) {
                var inset = Math.max(1, tile * 0.14)
                var side = pal.wallSide
                try { side = shade(pal.wallSide, h) } catch (e3) {}
                ctx.fillStyle = side
                ctx.fillRect(x + inset, y + inset, tile - inset * 2, tile - inset * 2)
                ctx.strokeStyle = pal.shadow || side
                ctx.beginPath()
                ctx.moveTo(x + inset, y + tile * 0.46)
                ctx.lineTo(x + tile - inset, y + tile * 0.46)
                ctx.stroke()
              }
            }
          }
          if (root.ornamentMill && hole.cup && pal.pole && pal.flag) {
            var mx = hole.cup.x * tile
            var my = hole.cup.y * tile - tile * 0.85
            ctx.fillStyle = pal.pole
            ctx.fillRect(mx - Math.max(1, tile * 0.04), my, Math.max(2, tile * 0.08), tile * 0.7)
            ctx.fillStyle = pal.flag
            ctx.beginPath()
            ctx.moveTo(mx, my)
            ctx.lineTo(mx + tile * 0.42, my + tile * 0.16)
            ctx.lineTo(mx, my + tile * 0.32)
            ctx.fill()
          }
        }
      }

      Canvas {
        id: fx
        anchors.fill: parent
        onPaint: {
          var ctx = getContext("2d")
          if (!ctx) return
          ctx.clearRect(0, 0, width, height)
          var tile = root.tile
          var pal = root.colors || {}
          var w = root.world
          if (!w || !pal) return
          root.paintFieldWeather(ctx, tile, width, height)
          var trail = w.sim && w.sim.trail ? w.sim.trail : []
          if (trail.length && pal.aim) {
            ctx.fillStyle = pal.aim
            for (var t = 0; t < trail.length; t++)
              ctx.fillRect(trail[t].x * tile - 1, trail[t].y * tile - 1, 2, 2)
          }
          var parts = root.bits || []
          for (var p = 0; p < parts.length; p++) {
            var bit = parts[p]
            var col = pal.particle
            if (bit.kind === "splash") col = pal.splash
            else if (bit.kind === "sand") col = pal.sand
            else if (bit.kind === "spark") col = pal.spark
            if (!col) continue
            ctx.globalAlpha = Math.max(0, Math.min(1, (bit.life || 0) / (bit.max || 0.5)))
            ctx.fillStyle = col
            ctx.fillRect(bit.x * tile, bit.y * tile, 3, 3)
          }
          ctx.globalAlpha = 1
          root.paintAim(ctx, tile, w)
        }
      }

      Rectangle {
        visible: root.screenName === "play" || root.screenName === "editor"
        x: root.cupX * root.tile - root.tile * 0.16
        y: root.cupY * root.tile - root.tile * 0.16
        width: root.tile * 0.32
        height: root.tile * 0.32
        radius: width / 2
        color: root.tone("cup", "black")
        border.width: 1
        border.color: root.tone("cupRim", "white")
      }

      Rectangle {
        visible: root.screenName === "play"
        x: root.cupX * root.tile
        y: root.cupY * root.tile - root.tile * 0.85
        width: Math.max(1, root.tile * 0.06)
        height: root.tile * 0.7
        color: root.tone("pole", "white")
      }

      Canvas {
        id: flagMark
        visible: root.screenName === "play"
        x: root.cupX * root.tile
        y: root.cupY * root.tile - root.tile * 0.85
        width: root.tile * 0.55
        height: root.tile * 0.36
        onPaint: {
          var ctx = getContext("2d")
          ctx.reset()
          ctx.fillStyle = root.tone("flag", "white")
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(width, height * 0.45)
          ctx.lineTo(0, height)
          ctx.fill()
        }
        onVisibleChanged: requestPaint()
        Component.onCompleted: requestPaint()
      }

      Rectangle {
        visible: root.screenName === "editor" && root.holeObj
        x: root.teeX * root.tile - root.tile * 0.18
        y: root.teeY * root.tile - root.tile * 0.18
        width: root.tile * 0.36
        height: root.tile * 0.36
        radius: 2
        color: "transparent"
        border.width: 2
        border.color: root.tone("text")
      }

      Rectangle {
        visible: root.screenName === "play"
        x: root.ballX * root.tile - root.tile * 0.14
        y: root.ballY * root.tile - root.tile * 0.14
        width: root.tile * 0.28
        height: root.tile * 0.28
        scale: Math.max(0.15, 1 - root.sinkT * 0.85)
        radius: width / 2
        color: root.tone("ball", "white")
        border.width: 2
        border.color: root.tone("ballRing", "black")
      }

      Rectangle {
        visible: root.screenName === "editor" && root.allowEditor && root.holeObj
        x: root.cursorC * root.tile
        y: root.cursorR * root.tile
        width: root.tile
        height: root.tile
        color: "transparent"
        border.width: 2
        border.color: root.tone("focus")
      }
    }

    Item {
      id: zoomWind
      visible: root.playZoomLive
      x: root.zoomWindX
      y: root.zoomWindY
      width: Math.max(96, root.hudText * 5.6)
      height: root.hudText + 14
      Rectangle {
        anchors.fill: parent
        radius: 4
        color: root.tone("panel")
        border.width: 1
        border.color: root.tone("panelEdge")
        opacity: 0.94
      }
      Row {
        anchors.fill: parent
        anchors.leftMargin: 6
        anchors.rightMargin: 8
        spacing: 6
        Canvas {
          id: zoomWindMark
          width: Math.max(16, parent.height - 6)
          height: width
          anchors.verticalCenter: parent.verticalCenter
          rotation: root.windAngle * 180 / Math.PI
          onPaint: {
            var ctx = getContext("2d")
            if (!ctx) return
            ctx.reset()
            var ink = root.tone("wind")
            if (!ink || ink === "transparent") return
            ctx.fillStyle = ink
            ctx.beginPath()
            ctx.moveTo(width * 0.94, height * 0.5)
            ctx.lineTo(width * 0.46, height * 0.08)
            ctx.lineTo(width * 0.46, height * 0.32)
            ctx.lineTo(width * 0.06, height * 0.32)
            ctx.lineTo(width * 0.06, height * 0.68)
            ctx.lineTo(width * 0.46, height * 0.68)
            ctx.lineTo(width * 0.46, height * 0.92)
            ctx.closePath()
            ctx.fill()
          }
          onWidthChanged: requestPaint()
          onRotationChanged: requestPaint()
          Component.onCompleted: requestPaint()
        }
        Text {
          text: root.windMph < 1 ? "Calm" : (Math.round(root.windMph) + " mph")
          color: root.tone("text")
          font.family: root.fontFamily
          font.pixelSize: Math.max(14, root.hudText)
          font.bold: true
          textFormat: Text.PlainText
          anchors.verticalCenter: parent.verticalCenter
        }
      }
    }

    MouseArea {
      anchors.fill: parent
      acceptedButtons: Qt.LeftButton
      hoverEnabled: root.playZoomLive
      property bool dragging: false
      property real lastX: 0
      property real lastY: 0
      onEntered: root.playPointerIn = true
      onExited: root.playPointerIn = false
      onCanceled: {
        dragging = false
        root.playDragging = false
      }

      function localCell(mx, my) {
        var scale = layer.scale > 0 ? layer.scale : 1
        return {
          c: Math.floor((mx - layer.x) / (root.tile * scale)),
          r: Math.floor((my - layer.y) / (root.tile * scale))
        }
      }

      onPressed: function(mouse) {
        root.forceActiveFocus()
        root.notePointer(mouse.x, mouse.y)
        if (root.overlayName || root.showMenu) return
        if (root.screenName === "editor") {
          if (!root.allowEditor) return
          var cell = localCell(mouse.x, mouse.y)
          if (root.api) root.api.editorPointer(root.world, cell.c, cell.r, true)
          return
        }
        dragging = true
        root.playDragging = !root.terrainOn
        lastX = mouse.x
        lastY = mouse.y
      }
      onPositionChanged: function(mouse) {
        root.notePointer(mouse.x, mouse.y)
        if (root.overlayName || root.showMenu) return
        if (root.screenName === "editor") {
          if (!root.allowEditor) return
          var cell = localCell(mouse.x, mouse.y)
          if (root.api && root.world && root.world.editor && root.world.editor.stroking)
            root.api.editorPointer(root.world, cell.c, cell.r, false)
          return
        }
        if (!dragging || !root.api) return
        if (root.terrainOn) {
          var scale = layer.scale > 0 ? layer.scale : 1
          root.api.panInspect(root.world, (lastX - mouse.x) / (root.tile * scale), (lastY - mouse.y) / (root.tile * scale))
          lastX = mouse.x
          lastY = mouse.y
          return
        }
        var delta = root.aimDelta(mouse.x, mouse.y)
        root.api.aimFromDrag(root.world, delta.dx, delta.dy)
        if (fx) fx.requestPaint()
      }
      onReleased: function(mouse) {
        root.playDragging = false
        if (root.screenName === "editor") {
          if (root.api) root.api.editorPointerUp(root.world)
          return
        }
        if (!dragging) return
        dragging = false
        if (!root.terrainOn && root.api) root.api.shoot(root.world)
        if (fx) fx.requestPaint()
      }
      onWheel: function(wheel) {
        if (root.terrainOn && root.api) {
          root.api.zoomInspect(root.world, wheel.angleDelta.y > 0 ? 1.1 : 0.9)
          wheel.accepted = true
          return
        }
        if (root.playZoomLive) {
          root.stepPlayZoom(wheel.angleDelta.y > 0 ? LayoutJs.OmaLayout.ZOOM_STEP : -LayoutJs.OmaLayout.ZOOM_STEP)
          wheel.accepted = true
        }
      }
    }
  }

  Column {
    x: 8
    y: parent.height - root.bottomBar + 4
    width: parent.width - 16
    spacing: 6
    visible: root.screenName === "play"

    Row {
      id: meterRow
      width: parent.width
      spacing: 3
      visible: !root.terrainOn
      Repeater {
        model: 16
        Rectangle {
          required property int index
          width: Math.max(2, (meterRow.width - 15 * meterRow.spacing) / 16)
          height: root.meterH
          radius: 2
          color: {
            var mark = (index + 1) / 16
            if (root.aimPower + 0.001 < mark) return root.tone("meterOff")
            if (mark > 0.82) return root.tone("meterHot")
            return root.tone("meterOn")
          }
          border.width: 1
          border.color: root.tone("meterEdge")
        }
      }
    }

    Row {
      anchors.horizontalCenter: parent.horizontalCenter
      spacing: 10
      visible: !root.terrainOn
      FocusButton {
        label: "Putt"
        fill: root.tone("button")
        ink: root.tone("buttonText")
        edge: root.tone("panelEdge")
        ring: root.tone("focus")
        fontFamily: root.fontFamily
        fontPixelSize: Math.max(14, Math.min(18, root.hudText))
        passPlay: root.overlayName === ""
        onActivated: if (root.api && root.world) root.api.shoot(root.world)
      }
      FocusButton {
        label: "Menu"
        fill: root.tone("panel")
        ink: root.tone("text")
        edge: root.tone("panelEdge")
        ring: root.tone("focus")
        fontFamily: root.fontFamily
        fontPixelSize: Math.max(14, Math.min(18, root.hudText))
        passPlay: root.overlayName === ""
        onActivated: if (root.api && root.world) root.api.setOverlay(root.world, "pause")
      }
      FocusButton {
        visible: root.hostName !== "panel"
        activeFocusOnTab: root.hostName !== "panel"
        label: "Zoom"
        lit: root.playZoomOn
        fill: root.playZoomOn ? root.tone("button") : root.tone("panel")
        ink: root.playZoomOn ? root.tone("buttonText") : root.tone("text")
        edge: root.tone("panelEdge")
        ring: root.tone("focus")
        fontFamily: root.fontFamily
        fontPixelSize: Math.max(14, Math.min(18, root.hudText))
        passPlay: root.overlayName === ""
        onActivated: root.playZoomOn = !root.playZoomOn
      }
    }

    Text {
      width: parent.width
      horizontalAlignment: Text.AlignHCenter
      objectName: "hudLine"
      text: {
        var line = root.messageLine || root.holeWord || root.statusLine
        if (root.soundAvailable || !root.soundNote) return line
        var hint = root.soundNote
        return line ? (line + "  " + hint) : hint
      }
      color: root.tone("text")
      font.family: root.fontFamily
      font.pixelSize: Math.max(13, Math.min(18, Math.round(root.hudText * 0.7)))
      elide: Text.ElideRight
      textFormat: Text.PlainText
      visible: text !== ""
    }
  }

  Column {
    visible: root.screenName === "editor" && root.allowEditor
    anchors.left: parent.left
    anchors.right: parent.right
    anchors.bottom: parent.bottom
    anchors.margins: 6
    spacing: 4

    Row {
      spacing: 4
      PlainLine {
        text: root.courseName
        placeholderText: "Course name"
        maximumLength: 32
        fill: root.tone("panel")
        ink: root.tone("text")
        dim: root.tone("textDim")
        edge: root.tone("panelEdge")
        ring: root.tone("focus")
        fontFamily: root.fontFamily
        onAccepted: function(value) { if (root.api) root.api.setCourseName(root.world, value) }
        onRejected: root.forceActiveFocus()
      }
      PlainLine {
        text: root.holeName
        placeholderText: "Hole name"
        maximumLength: 42
        fill: root.tone("panel")
        ink: root.tone("text")
        dim: root.tone("textDim")
        edge: root.tone("panelEdge")
        ring: root.tone("focus")
        fontFamily: root.fontFamily
        onAccepted: function(value) { if (root.api) root.api.setHoleName(root.world, value) }
        onRejected: root.forceActiveFocus()
      }
      PlainLine {
        text: root.authorName
        placeholderText: "Author"
        maximumLength: 32
        fill: root.tone("panel")
        ink: root.tone("text")
        dim: root.tone("textDim")
        edge: root.tone("panelEdge")
        ring: root.tone("focus")
        fontFamily: root.fontFamily
        onAccepted: function(value) { if (root.api) root.api.setAuthor(root.world, value) }
        onRejected: root.forceActiveFocus()
      }
    }

    Text {
      id: editorStatus
      width: parent.width
      visible: root.statusLine !== ""
      text: root.statusLine
      color: root.tone("text")
      font.family: root.fontFamily
      font.pixelSize: 13
      elide: Text.ElideRight
      textFormat: Text.PlainText
    }

    Flow {
      width: parent.width
      spacing: 4
      Repeater {
        model: root.api ? root.api.TOOLS : []
        FocusButton {
          required property string modelData
          label: modelData
          lit: modelData === root.toolName
          fill: root.tone("panel")
          ink: root.tone("text")
          edge: root.tone("panelEdge")
          ring: root.tone("focus")
          fontFamily: root.fontFamily
          onActivated: if (root.api) root.api.setTool(root.world, modelData)
        }
      }
    }

    Flow {
      width: parent.width
      spacing: 4
      FocusButton { label: "Par -"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api && root.holeObj) root.api.setPar(root.world, root.holeObj.par - 1) }
      FocusButton { label: "Par +"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api && root.holeObj) root.api.setPar(root.world, root.holeObj.par + 1) }
      FocusButton { label: "Wider"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.resizeCurrent(root.world, 1, 0) }
      FocusButton { label: "Narrower"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.resizeCurrent(root.world, -1, 0) }
      FocusButton { label: "Taller"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.resizeCurrent(root.world, 0, 1) }
      FocusButton { label: "Shorter"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.resizeCurrent(root.world, 0, -1) }
      FocusButton { label: "Add hole"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.addHole(root.world) }
      FocusButton { label: "Duplicate"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.duplicateHole(root.world) }
      FocusButton { label: "Delete hole"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.deleteHole(root.world) }
      FocusButton { label: "Playtest"; fill: root.tone("button"); ink: root.tone("buttonText"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.playtest(root.world) }
      FocusButton { label: "Save"; fill: root.tone("button"); ink: root.tone("buttonText"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.remember(root.world) }
      FocusButton { label: "Import"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: { if (root.api) root.api.setOverlay(root.world, "import"); root.inboxRefresh() } }
      FocusButton { label: "Export"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: root.exportRequested() }
      FocusButton { label: "Undo"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.undoEdit(root.world) }
      FocusButton { label: "Redo"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.redoEdit(root.world) }
      FocusButton { label: "Done"; fill: root.tone("panel"); ink: root.tone("text"); edge: root.tone("panelEdge"); ring: root.tone("focus"); fontFamily: root.fontFamily
        onActivated: if (root.api) root.api.leaveEditor(root.world) }
    }
  }

  Rectangle {
    visible: root.screenName === "editor" && !root.allowEditor
    anchors.centerIn: parent
    width: Math.min(parent.width - 24, 380)
    height: editorNote.implicitHeight + 28
    color: root.tone("panel")
    border.width: 2
    border.color: root.tone("panelEdge")
    Column {
      id: editorNote
      anchors.centerIn: parent
      width: parent.width - 20
      spacing: 8
      Text {
        width: parent.width
        wrapMode: Text.WordWrap
        text: "The editor is in the window and full screen."
        color: root.tone("text")
        font.family: root.fontFamily
        font.pixelSize: 14
        textFormat: Text.PlainText
      }
      FocusButton {
        label: "Open window"
        fill: root.tone("button")
        ink: root.tone("buttonText")
        edge: root.tone("panelEdge")
        ring: root.tone("focus")
        fontFamily: root.fontFamily
        onActivated: root.surfaceRequested("window")
      }
    }
  }

  Item {
    id: menuLayer
    visible: root.showMenu
    anchors.fill: parent

    Rectangle {
      anchors.fill: parent
      color: root.tone("shadow")
      opacity: 0.72
    }

    MouseArea {
      anchors.fill: parent
      onPressed: function(mouse) { mouse.accepted = true }
    }

    Rectangle {
      id: menuCard
      objectName: "menuCard"
      anchors.centerIn: parent
      width: Math.min(parent.width - 28, 460)
      // Row height is estimated so the card size does not depend on the
      // list viewport. A short list fits. A long list scrolls inside the card.
      readonly property bool infoOn: root.overlayName === "help" || root.overlayName === "card"
      readonly property int scrollCount: root.menuScroll ? root.menuScroll.length : 0
      readonly property real scrollEst: scrollCount > 0 ? scrollCount * 48 : 0
      readonly property real infoEst: infoOn ? infoText.implicitHeight : 0
      readonly property real pinEst: pinCol.implicitHeight
      readonly property real headEst: headerCol.implicitHeight
      readonly property real gaps: (infoOn ? 8 : 0) + (scrollCount > 0 ? 8 : 0) + (pinEst > 0 ? 8 : 0)
      readonly property real chrome: 28 + headEst + pinEst + gaps
      readonly property real need: chrome + infoEst + scrollEst
      readonly property real avail: Math.max(80, parent.height - 24)
      readonly property real body: Math.max(0, height - chrome)
      height: Math.min(avail, Math.max(80, need))
      radius: 10
      color: root.tone("panel")
      border.width: 2
      border.color: root.tone("panelEdge")
      clip: true

      Column {
        id: headerCol
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.margins: 14
        spacing: 8

        Item {
          id: titleMarkBox
          width: parent.width
          height: (root.screenName === "picker" && root.overlayName === "") ? titleLogo.implicitHeight + titleWord.implicitHeight + 6 : 0
          visible: height > 0
          LogoGlyph {
            id: titleLogo
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.top: parent.top
            size: root.hostName === "fullscreen" ? 120 : (root.hostName === "window" ? 96 : 56)
            titleMark: true
            colors: root.colors
            ink: root.tone("text")
            focus: false
            activeFocusOnTab: false
          }
          Text {
            id: titleWord
            objectName: "titleWord"
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.top: titleLogo.bottom
            anchors.topMargin: 2
            text: "OmaPutt"
            color: root.tone("text")
            font.family: root.fontFamily
            font.pixelSize: root.hostName === "panel" ? 14 : 22
            font.bold: true
            textFormat: Text.PlainText
          }
        }

        Text {
          width: parent.width
          text: root.overlayName === "help" ? "Keys" : root.overlayName === "card" ? "Scorecard" : root.overlayName === "hole" ? (root.holeSummary || root.holeWord) : root.overlayName === "pause" ? "Paused" : root.overlayName === "settings" ? "Settings" : root.overlayName === "import" || root.overlayName === "import-ask" ? "Import" : root.screenName === "picker" ? "Courses" : "OmaPutt"
          color: root.tone("text")
          font.family: root.fontFamily
          font.pixelSize: root.overlayName === "hole" ? Math.max(15, Math.min(18, root.hudText)) : Math.max(16, Math.min(22, root.hudText))
          font.bold: true
          wrapMode: Text.WordWrap
          textFormat: Text.PlainText
        }

        Text {
          width: parent.width
          visible: root.overlayName === "settings" && root.statusLine !== ""
          text: root.statusLine
          color: root.tone("text")
          font.family: root.fontFamily
          font.pixelSize: Math.max(13, Math.min(16, root.hudText))
          wrapMode: Text.WordWrap
          textFormat: Text.PlainText
        }

        Text {
          width: parent.width
          visible: root.overlayName === "import" && root.importLine !== ""
          text: root.importLine
          color: root.tone("text")
          font.family: root.fontFamily
          font.pixelSize: Math.max(13, Math.min(16, root.hudText))
          wrapMode: Text.WordWrap
          textFormat: Text.PlainText
        }

        Text {
          width: parent.width
          visible: root.overlayName === "import-ask"
          text: "This course is not saved. Import keeps it in the editor and does not write it."
          color: root.tone("text")
          font.family: root.fontFamily
          font.pixelSize: Math.max(13, Math.min(16, root.hudText))
          wrapMode: Text.WordWrap
          textFormat: Text.PlainText
        }
      }

      Flickable {
        id: infoFlick
        objectName: "infoFlick"
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.leftMargin: 14
        anchors.rightMargin: 14
        anchors.top: headerCol.bottom
        anchors.topMargin: menuCard.infoOn ? 8 : 0
        visible: menuCard.infoOn
        clip: true
        interactive: true
        boundsBehavior: Flickable.StopAtBounds
        height: menuCard.infoOn ? menuCard.body : 0
        contentHeight: infoText.implicitHeight
        Text {
          id: infoText
          width: infoFlick.width
          text: root.overlayName === "card" ? root.cardBody : root.helpBody
          color: root.tone("text")
          font.family: root.fontFamily
          font.pixelSize: Math.max(13, Math.min(16, root.hudText))
          wrapMode: Text.WordWrap
          textFormat: Text.PlainText
        }
      }

      ListView {
        id: menuList
        objectName: "menuList"
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.leftMargin: 14
        anchors.rightMargin: 14
        anchors.top: headerCol.bottom
        anchors.topMargin: menuCard.scrollCount > 0 ? 8 : 0
        visible: menuCard.scrollCount > 0
        clip: true
        interactive: true
        keyNavigationEnabled: false
        boundsBehavior: Flickable.StopAtBounds
        height: menuCard.scrollCount > 0 ? menuCard.body : 0
        model: root.menuScroll
        spacing: 4
        cacheBuffer: 240
        delegate: FocusButton {
          required property var modelData
          required property int index
          width: menuList.width
          label: modelData.label
          menuId: modelData.id
          menuPos: index
          arrowsMove: true
          fill: modelData.id === "next" ? root.tone("button") : root.tone("panel")
          ink: modelData.id === "next" ? root.tone("buttonText") : root.tone("text")
          edge: root.tone("panelEdge")
          ring: root.tone("focus")
          fontFamily: root.fontFamily
          fontPixelSize: Math.max(14, Math.min(18, root.hudText))
          onMoveRequested: function(dir) { root.focusMenuStep(dir) }
          onActivated: root.act(modelData.id)
        }
      }

      Column {
        id: pinCol
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.leftMargin: 14
        anchors.rightMargin: 14
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 14
        spacing: 4
        visible: root.menuPin && root.menuPin.length > 0
        Repeater {
          id: pinRep
          model: root.menuPin
          FocusButton {
            required property var modelData
            required property int index
            width: pinCol.width
            label: modelData.label
            menuId: modelData.id
            menuPos: (root.menuScroll ? root.menuScroll.length : 0) + index
            arrowsMove: true
            fill: root.tone("panel")
            ink: root.tone("text")
            edge: root.tone("panelEdge")
            ring: root.tone("focus")
            fontFamily: root.fontFamily
            fontPixelSize: Math.max(14, Math.min(18, root.hudText))
            onMoveRequested: function(dir) { root.focusMenuStep(dir) }
            onActivated: root.act(modelData.id)
          }
        }
      }
    }
  }

  Component.onCompleted: {
    helpBody = helpFor("picker", "")
    if (active) pull()
  }
}
