// Panel fit and play-zoom camera. No QML imports. ES5 so the same file
// loads under QML ".pragma library" and under node (tests strip the pragma).
.pragma library
var OmaLayout = (function () {
  // Chrome that does not depend on the panel's width. The panel HUD type
  // stays at 14, so these bars do not grow after the card is sized.
  var LOGO = 28
  var STAGE_INSET = 8
  var PANEL_TOP = 40
  var PANEL_BOTTOM = 76
  var MIN_W = 340
  var MAX_W = 760
  var PREFERRED_H = 640
  var MIN_H = 240
  var MAX_H = 760
  var WIDTH_FRACTION = 0.8
  var COMPACT_W = 440
  var COMPACT_H = 640
  var ZOOM_MIN = 1.5
  var ZOOM_MAX = 3
  var ZOOM_DEFAULT = 2
  var ZOOM_STEP = 0.25

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v)
  }

  function limits(screenW, screenH, maxW, maxH) {
    var sw = screenW > 0 ? screenW : 1920
    var sh = screenH > 0 ? screenH : 1080
    var capW = Math.min(MAX_W, Math.floor(sw * WIDTH_FRACTION))
    var capH = Math.min(MAX_H, Math.floor(sh * WIDTH_FRACTION))
    if (maxW > 0) capW = Math.min(capW, Math.floor(maxW))
    if (maxH > 0) capH = Math.min(capH, Math.floor(maxH))
    if (capW < 160) capW = 160
    if (capH < 160) capH = 160
    var minW = Math.min(MIN_W, capW)
    var minH = Math.min(MIN_H, capH)
    var preferredH = Math.min(PREFERRED_H, capH)
    if (preferredH < minH) preferredH = minH
    return {
      minW: minW,
      maxW: capW,
      minH: minH,
      maxH: capH,
      preferredH: preferredH
    }
  }

  function pack(cols, rows, tile, frame) {
    var fieldW = cols * tile
    var fieldH = rows * tile
    var contentW = fieldW + frame.left + frame.right + STAGE_INSET
    var contentH = fieldH + frame.top + frame.bottom + LOGO + PANEL_TOP + PANEL_BOTTOM
    return {
      contentWidth: contentW,
      contentHeight: contentH,
      fieldWidth: fieldW,
      fieldHeight: fieldH,
      tile: tile,
      gutter: 0,
      compact: false
    }
  }

  function finish(fit, lim) {
    fit.minWidth = lim.minW
    fit.maxWidth = lim.maxW
    fit.minHeight = lim.minH
    fit.maxHeight = lim.maxH
    fit.preferredHeight = lim.preferredH
    return fit
  }

  // content width is the field plus the card frame and the 8 px stage inset.
  // A wide hole drops the tile, and the height with it, so the field still
  // meets the side edges.
  function panelContent(opts) {
    opts = opts || {}
    var frame = {
      left: opts.frameLeft > 0 ? opts.frameLeft : 0,
      right: opts.frameRight > 0 ? opts.frameRight : 0,
      top: opts.frameTop > 0 ? opts.frameTop : 0,
      bottom: opts.frameBottom > 0 ? opts.frameBottom : 0
    }
    var lim = limits(opts.screenW, opts.screenH, opts.maxW, opts.maxH)
    if (!opts.haveHole) {
      return finish({
        contentWidth: clamp(COMPACT_W, lim.minW, lim.maxW),
        contentHeight: clamp(COMPACT_H, lim.minH, lim.maxH),
        fieldWidth: 0,
        fieldHeight: 0,
        tile: 0,
        gutter: 0,
        compact: true
      }, lim)
    }
    var cols = opts.cols > 0 ? (opts.cols | 0) : 1
    var rows = opts.rows > 0 ? (opts.rows | 0) : 1
    var chromeW = frame.left + frame.right + STAGE_INSET
    var chromeH = frame.top + frame.bottom + LOGO + PANEL_TOP + PANEL_BOTTOM
    var stageH = lim.preferredH - chromeH
    if (stageH < rows) stageH = rows
    var maxStageW = lim.maxW - chromeW
    if (maxStageW < cols) maxStageW = cols
    var minStageW = lim.minW - chromeW
    if (minStageW < 1) minStageW = 1
    var maxStageH = lim.maxH - chromeH
    if (maxStageH < rows) maxStageH = rows
    var tile = Math.floor(stageH / rows)
    if (tile < 1) tile = 1
    if (cols * tile > maxStageW) tile = Math.floor(maxStageW / cols)
    if (tile < 1) tile = 1
    if (cols * tile < minStageW) {
      var grown = Math.ceil(minStageW / cols)
      if (rows * grown <= maxStageH && cols * grown <= maxStageW) tile = grown
    }
    if (rows * tile > maxStageH) {
      tile = Math.floor(maxStageH / rows)
      if (tile < 1) tile = 1
    }
    if (cols * tile > maxStageW) {
      tile = Math.floor(maxStageW / cols)
      if (tile < 1) tile = 1
    }
    var fit = pack(cols, rows, tile, frame)
    var guard = 0
    while (guard++ < 80 && tile > 1 && (fit.contentWidth > lim.maxW || fit.contentHeight > lim.maxH)) {
      tile -= 1
      fit = pack(cols, rows, tile, frame)
    }
    fit.gutter = (fit.contentWidth - frame.left - frame.right - STAGE_INSET) - fit.fieldWidth
    return finish(fit, lim)
  }

  function stepZoom(current, delta) {
    var next = Math.round((current + delta) * 4) / 4
    return clamp(next, ZOOM_MIN, ZOOM_MAX)
  }

  // Keep the magnified field inside the stage. A field smaller than the
  // stage stays centered.
  function clampCamera(cam, field, view, scale) {
    var s = scale > 0 ? scale : 1
    var span = view / s
    if (!(field > span)) return field / 2
    var half = span / 2
    if (cam < half) return half
    if (cam > field - half) return field - half
    return cam
  }

  function layerOrigin(stageW, stageH, fieldW, fieldH, scale, camX, camY) {
    var s = scale > 0 ? scale : 1
    var cx = clampCamera(camX, fieldW, stageW, s)
    var cy = clampCamera(camY, fieldH, stageH, s)
    return {
      x: stageW / 2 - cx * s,
      y: stageH / 2 - cy * s,
      camX: cx,
      camY: cy
    }
  }

  // Screen pixels from the ball, the same vector aimFromDrag consumes.
  function aimDelta(stageX, stageY, layerX, layerY, scale, ballX, ballY, tile) {
    var s = scale > 0 ? scale : 1
    var bx = layerX + ballX * tile * s
    var by = layerY + ballY * tile * s
    return { dx: stageX - bx, dy: stageY - by }
  }

  return {
    LOGO: LOGO,
    STAGE_INSET: STAGE_INSET,
    PANEL_TOP: PANEL_TOP,
    PANEL_BOTTOM: PANEL_BOTTOM,
    MIN_W: MIN_W,
    MAX_W: MAX_W,
    PREFERRED_H: PREFERRED_H,
    MIN_H: MIN_H,
    MAX_H: MAX_H,
    COMPACT_W: COMPACT_W,
    COMPACT_H: COMPACT_H,
    ZOOM_MIN: ZOOM_MIN,
    ZOOM_MAX: ZOOM_MAX,
    ZOOM_DEFAULT: ZOOM_DEFAULT,
    ZOOM_STEP: ZOOM_STEP,
    panelContent: panelContent,
    stepZoom: stepZoom,
    clampCamera: clampCamera,
    layerOrigin: layerOrigin,
    aimDelta: aimDelta
  }
})()
if (typeof module !== "undefined") module.exports = OmaLayout
