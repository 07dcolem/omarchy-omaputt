// Read-only built-in courses. Custom courses are stored separately.
// Hyprlinks is the first built-in course. The other two are The Tiling Links and Dotfile Dunes.
.pragma library
var COURSE_NAME_HYPRLINKS = "Hyprlinks"
var OmaCourses = (function () {
  var SURF = {
    ".": "green", "F": "fairway", "R": "rough", "S": "sand", "W": "water",
    "#": "wall", " ": "void", "T": "green", "C": "green"
  }

  function holeFromMap(opts) {
    var rows = opts.map.length
    var cols = opts.map[0] ? opts.map[0].length : 0
    if (!cols) throw new Error("empty map")
    for (var i = 0; i < opts.map.length; i++) {
      if (opts.map[i].length !== cols) throw new Error("ragged map")
    }
    var surfaces = []
    var tee = { x: cols / 2, y: rows - 2 }
    var cup = { x: cols / 2, y: 1.5 }
    var sawT = false
    var sawC = false
    for (var r = 0; r < rows; r++) {
      var line = opts.map[r]
      for (var c = 0; c < cols; c++) {
        var ch = line.charAt(c) || " "
        var s = SURF[ch]
        if (!s) throw new Error("bad tile")
        surfaces.push(s)
        if (ch === "T") { tee = { x: c + 0.5, y: r + 0.5 }; sawT = true }
        if (ch === "C") { cup = { x: c + 0.5, y: r + 0.5 }; sawC = true }
      }
    }
    if (!sawT || !sawC) throw new Error("needs tee and cup")
    return {
      id: opts.id,
      name: opts.name,
      par: opts.par,
      cols: cols,
      rows: rows,
      surfaces: surfaces,
      heights: new Array(cols * rows).fill(0),
      tee: tee,
      cup: cup,
      ornament: opts.ornament || "",
      showpiece: !!opts.showpiece
    }
  }

  function playable(s) { return s === "green" || s === "fairway" || s === "rough" || s === "sand" }

  function rampY(hole, top, bottom) {
    for (var r = 0; r < hole.rows; r++) {
      var t = hole.rows <= 1 ? 0 : r / (hole.rows - 1)
      var v = top + (bottom - top) * t
      for (var c = 0; c < hole.cols; c++) {
        var i = r * hole.cols + c
        if (!playable(hole.surfaces[i] || "void")) continue
        hole.heights[i] = v
      }
    }
  }

  function sideHill(hole, left, right) {
    for (var r = 0; r < hole.rows; r++) {
      for (var c = 0; c < hole.cols; c++) {
        var i = r * hole.cols + c
        if (!playable(hole.surfaces[i] || "void")) continue
        var t = hole.cols <= 1 ? 0 : c / (hole.cols - 1)
        hole.heights[i] = (hole.heights[i] || 0) + left + (right - left) * t
      }
    }
  }

  function mound(hole, cx, cy, rad, peak) {
    for (var r = 0; r < hole.rows; r++) {
      for (var c = 0; c < hole.cols; c++) {
        var i = r * hole.cols + c
        if (!playable(hole.surfaces[i] || "void")) continue
        var d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy)
        if (d >= rad) continue
        var u = 1 - d / rad
        hole.heights[i] = Math.max(hole.heights[i] || 0, peak * u * u)
      }
    }
  }

  function bowl(hole, cx, cy, rad, depth) {
    for (var r = 0; r < hole.rows; r++) {
      for (var c = 0; c < hole.cols; c++) {
        var i = r * hole.cols + c
        if (!playable(hole.surfaces[i] || "void")) continue
        var d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy)
        if (d >= rad) continue
        var u = 1 - d / rad
        hole.heights[i] = (hole.heights[i] || 0) - depth * u * u
      }
    }
  }

  function dimple(hole) { bowl(hole, hole.cup.x, hole.cup.y, 0.58, 0.07) }

  function finish(hole) {
    var next = hole.heights.slice()
    for (var r = 0; r < hole.rows; r++) {
      for (var c = 0; c < hole.cols; c++) {
        var i = r * hole.cols + c
        var s = hole.surfaces[i]
        if (s === "water") next[i] = Math.min(next[i] || 0, 0) - 0.28
        if (s !== "wall") continue
        var m = 0
        for (var rr = r - 1; rr <= r + 1; rr++) {
          for (var cc = c - 1; cc <= c + 1; cc++) {
            if (rr < 0 || cc < 0 || rr >= hole.rows || cc >= hole.cols) continue
            var j = rr * hole.cols + cc
            if (playable(hole.surfaces[j] || "void")) m = Math.max(m, hole.heights[j] || 0)
          }
        }
        next[i] = m
      }
    }
    hole.heights = next.map(function (h) { return Math.max(-1.2, Math.min(8, h)) })
  }

  function sculpt(hole, fn) {
    fn(hole)
    dimple(hole)
    finish(hole)
    return hole
  }

  function grid(cols, rows, paint) {
    var map = []
    for (var r = 0; r < rows; r++) {
      var line = ""
      for (var c = 0; c < cols; c++) line += paint(c, r)
      map.push(line)
    }
    return map
  }

  function border(c, r, cols, rows) {
    return r === 0 || c === 0 || r === rows - 1 || c === cols - 1
  }

  function distSeg(x, y, a, b) {
    var vx = b[0] - a[0]
    var vy = b[1] - a[1]
    var len2 = vx * vx + vy * vy
    var t = len2 < 1e-8 ? 0 : ((x - a[0]) * vx + (y - a[1]) * vy) / len2
    if (t < 0) t = 0
    if (t > 1) t = 1
    return Math.hypot(x - (a[0] + vx * t), y - (a[1] + vy * t))
  }

  function distPoly(x, y, pts) {
    var best = 99
    for (var i = 1; i < pts.length; i++) {
      var d = distSeg(x, y, pts[i - 1], pts[i])
      if (d < best) best = d
    }
    return best
  }

  function inRects(c, r, rects) {
    for (var i = 0; i < rects.length; i++) {
      var q = rects[i]
      if (c >= q[0] && c <= q[2] && r >= q[1] && r <= q[3]) return true
    }
    return false
  }

  // cols/rows include the wall border. pts are integer cell coordinates.
  function polyHole(opts) {
    var cols = opts.cols
    var rows = opts.rows
    var tee = opts.pts[0]
    var cup = opts.pts[opts.pts.length - 1]
    var fair = opts.fair === undefined ? 1.15 : opts.fair
    var rough = opts.rough === undefined ? 2.15 : opts.rough
    var water = opts.water || []
    var map = grid(cols, rows, function (c, r) {
      if (border(c, r, cols, rows)) return "#"
      if (c === tee[0] && r === tee[1]) return "T"
      if (c === cup[0] && r === cup[1]) return "C"
      if (inRects(c, r, water)) return "W"
      var d = distPoly(c, r, opts.pts)
      if (d <= fair) return opts.inner || "F"
      if (d <= rough) return "R"
      return "S"
    })
    return holeFromMap({
      id: opts.id, name: opts.name, par: opts.par, map: map,
      showpiece: opts.showpiece, ornament: opts.ornament
    })
  }

  function emptyHole(n) {
    var cols = 10
    var rows = 15
    var map = grid(cols, rows, function (c, r) {
      if (border(c, r, cols, rows)) return "#"
      if (r === 2 && c === 5) return "C"
      if (r === rows - 3 && c === 5) return "T"
      return "."
    })
    return sculpt(holeFromMap({ id: "h-" + n + "-" + cols + "x" + rows, name: "Hole " + n, par: 3, map: map }), function (h) {
      rampY(h, 0.15, 0.9)
    })
  }

  var H1 = ["#########", "#.......#", "#...C...#", "#.......#", "#.......#", "#.......#", "#.......#", "#.......#", "#.......#", "#.......#", "#.......#", "#...T...#", "#.......#", "#########"]
  var H2 = ["###########", "#.......RR#", "#.......RR#", "#....C..RR#", "#.......RR#", "#.........#", "#.........#", "#.........#", "#.........#", "#.........#", "#.........#", "#.........#", "#....T....#", "#.........#", "#.........#", "###########"]
  var H3 = ["###########", "#C........#", "#.........#", "#.........#", "#.........#", "######....#", "######....#", "#.........#", "#.........#", "#.........#", "#.........#", "#....T....#", "#.........#", "#.........#", "#.........#", "###########"]
  var H4 = ["###########", "#.........#", "#....C....#", "#...S.S...#", "#...SSS...#", "#.........#", "#.........#", "#.........#", "#.........#", "#....FFF..#", "#....F....#", "#....T....#", "#.........#", "#.........#", "#.........#", "###########"]
  var H5 = ["#############", "#...........#", "#.....C.....#", "#...........#", "#...........#", "#WWWW...WWWW#", "#WWWW...WWWW#", "#WWWW...WWWW#", "#...........#", "#...........#", "#...........#", "#.....T.....#", "#...........#", "#...........#", "#############"]
  var H6 = ["#############", "#...........#", "#.....C.....#", "#...........#", "#...........#", "#...........#", "#...........#", "#...........#", "#...........#", "#...........#", "#...........#", "#...........#", "#.....T.....#", "#...........#", "#...........#", "#############"]
  var H7 = ["###########", "#.........#", "#....C....#", "#.........#", "#.........#", "#####.....#", "#####.....#", "#.........#", "#.........#", "#.....#####", "#.....#####", "#.........#", "#.........#", "#####.....#", "#####.....#", "#.........#", "#....T....#", "#.........#", "#.........#", "###########"]
  var H8 = ["#############", "#...........#", "#...........#", "#...........#", "#.....C.....#", "#...........#", "#...........#", "#...........#", "#...........#", "#...........#", "#...........#", "#...........#", "#.....T.....#", "#...........#", "#...........#", "#############"]
  var H9 = ["#############", "#RR.........#", "#RR..C......#", "#RR.........#", "#...........#", "#...........#", "#...SSSS....#", "#...........#", "#WWWWW......#", "#WWWWW......#", "#...........#", "######......#", "######......#", "#...........#", "#....FFF....#", "#....F......#", "#....T......#", "#...........#", "#...........#", "#############"]

  function hyprlinks() {
    var holes = [
      sculpt(holeFromMap({ id: "h1", name: "Open Green", par: 2, map: H1 }), function (h) {
        rampY(h, 0.1, 0.36)
        sideHill(h, 0, 1.05)
      }),
      sculpt(holeFromMap({ id: "h2", name: "Sidehill", par: 3, map: H2 }), function (h) {
        rampY(h, 0.08, 0.32)
        sideHill(h, 1.15, 0)
      }),
      sculpt(holeFromMap({ id: "h3", name: "Dogleg Left", par: 3, map: H3 }), function (h) {
        rampY(h, 0.46, 0.16)
        mound(h, 7.7, 7.6, 1.45, 0.78)
        sideHill(h, 0.02, 0.38)
      }),
      sculpt(holeFromMap({ id: "h4", name: "The Shelf", par: 3, map: H4 }), function (h) {
        rampY(h, 0.55, 0.12)
        mound(h, h.cup.x, h.cup.y + 1.55, 1.7, 0.62)
      }),
      sculpt(holeFromMap({ id: "h5", name: "Causeway", par: 3, map: H5 }), function (h) {
        rampY(h, 0.2, 0.16)
        sideHill(h, 0, 0.88)
        for (var r = 0; r < h.rows; r++) {
          for (var c = 0; c < h.cols; c++) {
            var i = r * h.cols + c
            if (h.surfaces[i] === "water") h.heights[i] = -0.15
          }
        }
      }),
      sculpt(holeFromMap({ id: "h6", name: "The Crown", par: 3, map: H6 }), function (h) {
        rampY(h, 0.2, 0.35)
        mound(h, h.cols / 2, h.rows * 0.48, 3.35, 2.55)
      }),
      sculpt(holeFromMap({ id: "h7", name: "Switchback", par: 4, map: H7 }), function (h) {
        rampY(h, 0.1, 1.15)
      }),
      sculpt(holeFromMap({ id: "h8", name: "Basin", par: 2, map: H8 }), function (h) {
        sideHill(h, 0.12, 0.78)
        bowl(h, h.cup.x - 1.35, h.cup.y + 1.15, 2.6, 0.42)
        for (var c = 0; c < h.cols; c++) {
          for (var r = h.rows - 4; r < h.rows; r++) {
            var i = r * h.cols + c
            if (playable(h.surfaces[i] || "void")) h.heights[i] = Math.max(h.heights[i] || 0, 0.32)
          }
        }
      }),
      sculpt(holeFromMap({ id: "h9", name: "Last Light", par: 4, map: H9, ornament: "mill" }), function (h) {
        rampY(h, 0.32, 0.5)
        mound(h, 8.5, 8.5, 2.2, 1.35)
        sideHill(h, 0.35, 0)
      })
    ]
    return {
      version: 1,
      id: "builtin-hyprlinks",
      name: COURSE_NAME_HYPRLINKS,
      author: "OmaPutt",
      windForward: false,
      holes: holes
    }
  }

  // Window panes. Every rail gap is four tiles or wider and lines up with a
  // straight lane, so a putt can pass. Green is only the disk around the cup.
  function tiling() {
    function near(c, r, p, rad) {
      var dx = c - p[0]
      var dy = r - p[1]
      return dx * dx + dy * dy <= rad * rad
    }
    function pane(spec) {
      var tee = spec.tee
      var cup = spec.cup
      var map = grid(spec.cols, spec.rows, function (c, r) {
        if (border(c, r, spec.cols, spec.rows)) return "#"
        var over = spec.paint(c, r)
        if (over) return over
        if (c === tee[0] && r === tee[1]) return "T"
        if (c === cup[0] && r === cup[1]) return "C"
        if (near(c, r, cup, spec.green || 2.1)) return "."
        if (spec.zone && spec.zone(c, r)) return "."
        return spec.fill || "F"
      })
      return sculpt(holeFromMap({
        id: spec.id, name: spec.name, par: spec.par, map: map
      }), spec.shape)
    }
    var holes = [
      pane({
        id: "t1", name: "Split Pane", par: 3, cols: 16, rows: 14,
        tee: [8, 11], cup: [8, 3], green: 2.6,
        paint: function (c, r) {
          if (r === 8 && (c < 4 || c > 12)) return "#"
          if (c < 4 || c > 12) return "R"
          return ""
        },
        zone: function (c, r) { return r < 8 && c >= 3 && c <= 13 },
        shape: function (h) { rampY(h, 0.16, 0.08); sideHill(h, 0.04, 0.22) }
      }),
      pane({
        id: "t2", name: "Stacked", par: 4, cols: 17, rows: 18,
        tee: [12, 15], cup: [5, 2], green: 2.2,
        paint: function (c, r) {
          if (r === 11 && (c < 10 || c > 14)) return "#"
          if (r === 6 && (c < 3 || c > 7)) return "#"
          if (c < 2 || c > 14) return "R"
          return ""
        },
        zone: function (c, r) { return r < 6 && c >= 2 && c <= 9 },
        shape: function (h) { rampY(h, 0.18, 0.06); sideHill(h, 0.08, 0.16) }
      }),
      pane({
        id: "t3", name: "Master", par: 4, cols: 17, rows: 16,
        tee: [12, 13], cup: [4, 3], green: 2.3,
        paint: function (c, r) {
          if (c === 8 && (r < 3 || r > 7)) return "#"
          if (r > 9 && c < 8) return "R"
          if (r < 9 && c > 8) return "R"
          return ""
        },
        zone: function (c, r) { return c < 8 && r <= 8 },
        shape: function (h) { rampY(h, 0.2, 0.08); sideHill(h, 0.28, 0.02) }
      }),
      pane({
        id: "t4", name: "Gaps", par: 3, cols: 17, rows: 16,
        tee: [8, 13], cup: [8, 2], green: 2.0,
        paint: function (c, r) {
          if (r >= 6 && r <= 9 && (c < 6 || c > 10)) return " "
          if (c < 4 || c > 12) return "R"
          return ""
        },
        shape: function (h) { rampY(h, 0.22, 0.06) }
      }),
      pane({
        id: "t5", name: "Four Tiles", par: 4, cols: 18, rows: 18,
        tee: [4, 15], cup: [14, 3], green: 2.0,
        paint: function (c, r) {
          var hGap = (c >= 3 && c <= 6) || (c >= 12 && c <= 15)
          var vGap = (r >= 3 && r <= 6) || (r >= 12 && r <= 15)
          if (r === 9 && c === 9) return "#"
          if (r === 9 && !hGap) return "#"
          if (c === 9 && !vGap) return "#"
          return ""
        },
        shape: function (h) { rampY(h, 0.12, 0.28) }
      }),
      pane({
        id: "t6", name: "Title Bars", par: 4, cols: 17, rows: 22,
        tee: [12, 19], cup: [6, 2], green: 1.7,
        paint: function (c, r) {
          if (r === 15 && (c < 9 || c > 14)) return "#"
          if (r === 8 && (c < 3 || c > 8)) return "#"
          if (c < 2 || c > 14) return "R"
          return ""
        },
        shape: function (h) { rampY(h, 0.18, 0.06); sideHill(h, 0.05, 0.16) }
      }),
      pane({
        id: "t7", name: "Floating", par: 4, cols: 18, rows: 18,
        tee: [13, 15], cup: [5, 3], green: 1.8,
        paint: function (c, r) {
          var top = r >= 2 && r <= 8 && c >= 2 && c <= 11
          var bot = r >= 10 && r <= 16 && c >= 7 && c <= 15
          var bridge = r >= 7 && r <= 12 && c >= 5 && c <= 13
          if (top || bot || bridge) return ""
          return " "
        },
        shape: function (h) { rampY(h, 0.16, 0.1); sideHill(h, 0.05, 0.2) }
      }),
      pane({
        id: "t8", name: "Nested", par: 3, cols: 18, rows: 20,
        tee: [9, 17], cup: [9, 4], green: 1.7,
        paint: function (c, r) {
          var frame = (r === 9 || r === 2 || c === 4 || c === 14) && r >= 2 && r <= 9 && c >= 4 && c <= 14
          var door = r === 9 && c >= 7 && c <= 11
          if (frame && !door) return "#"
          if (r >= 11 && r <= 13 && (c < 7 || c > 11)) return "S"
          if (c < 6 || c > 12) return "R"
          return ""
        },
        shape: function (h) { rampY(h, 0.28, 0.06); sideHill(h, 0.18, 0.04) }
      }),
      pane({
        id: "t9", name: "Workspace", par: 4, cols: 17, rows: 22,
        tee: [12, 19], cup: [5, 2], green: 1.6,
        paint: function (c, r) {
          if (r === 15 && (c < 9 || c > 14)) return "#"
          if (r === 8 && (c < 3 || c > 8)) return "#"
          if (c < 2 || c > 14) return "R"
          return ""
        },
        shape: function (h) { rampY(h, 0.26, 0.04); sideHill(h, 0.12, 0.02) }
      })
    ]
    return {
      version: 1,
      id: "builtin-tiling",
      name: "The Tiling Links",
      author: "OmaPutt",
      windForward: false,
      holes: holes
    }
  }

  // Sand everywhere off a wide ribbon. Water sits beside the ribbon, never
  // across it. Ridges are lightness-only height, kept off the playing line.
  function dunes() {
    function keepRibbon(hole, pts, fair) {
      var limit = fair + 0.8
      for (var r = 0; r < hole.rows; r++) {
        for (var c = 0; c < hole.cols; c++) {
          var i = r * hole.cols + c
          if (hole.surfaces[i] !== "water") continue
          if (distPoly(c, r, pts) <= limit) hole.surfaces[i] = "sand"
        }
      }
    }
    function apron(hole, rad) {
      for (var r = 0; r < hole.rows; r++) {
        for (var c = 0; c < hole.cols; c++) {
          var i = r * hole.cols + c
          if (!playable(hole.surfaces[i])) continue
          if (Math.hypot(c + 0.5 - hole.cup.x, r + 0.5 - hole.cup.y) <= rad) hole.surfaces[i] = "green"
        }
      }
    }
    function dune(spec) {
      var hole = polyHole({
        id: spec.id, name: spec.name, par: spec.par,
        cols: spec.cols, rows: spec.rows,
        pts: spec.pts, fair: spec.fair, rough: spec.rough,
        inner: "F", water: spec.water || []
      })
      keepRibbon(hole, spec.pts, spec.fair)
      apron(hole, spec.apron || 1.6)
      return sculpt(hole, spec.shape)
    }
    var holes = [
      dune({
        id: "d1", name: "Shebang", par: 3, cols: 16, rows: 16,
        pts: [[8, 13], [8, 3]], fair: 2.3, rough: 3.5, apron: 4.2,
        water: [[2, 6, 4, 11]],
        shape: function (h) { rampY(h, 0.22, 0.06); sideHill(h, 0.06, 0.32) }
      }),
      dune({
        id: "d2", name: "Indent", par: 3, cols: 18, rows: 18,
        pts: [[4, 15], [4, 9], [13, 9], [13, 3]], fair: 2.2, rough: 3.3, apron: 3.2,
        water: [[7, 11, 12, 15], [15, 4, 16, 8]],
        shape: function (h) { rampY(h, 0.2, 0.08); sideHill(h, 0.1, 0.28) }
      }),
      dune({
        id: "d3", name: "Comment", par: 4, cols: 18, rows: 20,
        pts: [[14, 17], [14, 11], [4, 11], [4, 5], [13, 5], [13, 2]],
        fair: 2.15, rough: 3.1, apron: 2.6,
        water: [[6, 12, 12, 16], [1, 6, 3, 10]],
        shape: function (h) { rampY(h, 0.18, 0.08); sideHill(h, 0.22, 0.04) }
      }),
      dune({
        id: "d4", name: "Export", par: 4, cols: 18, rows: 20,
        pts: [[3, 17], [3, 11], [14, 11], [14, 5], [5, 5], [5, 2]],
        fair: 2.05, rough: 3.0, apron: 2.2,
        water: [[6, 12, 13, 16], [1, 6, 3, 9]],
        shape: function (h) { rampY(h, 0.26, 0.06); sideHill(h, 0.04, 0.24) }
      }),
      dune({
        id: "d5", name: "Alias", par: 4, cols: 20, rows: 22,
        pts: [[16, 19], [16, 14], [4, 14], [4, 8], [15, 8], [15, 3]],
        fair: 2.0, rough: 2.9, apron: 1.8,
        water: [[6, 15, 14, 18], [1, 9, 3, 13], [17, 4, 18, 7]],
        shape: function (h) {
          rampY(h, 0.22, 0.06)
          sideHill(h, 0.16, 0.04)
          mound(h, 1.5, 11, 1.6, 0.7)
        }
      }),
      dune({
        id: "d6", name: "Umask", par: 4, cols: 20, rows: 22,
        pts: [[4, 19], [4, 14], [15, 14], [15, 8], [5, 8], [5, 3]],
        fair: 1.95, rough: 2.8, apron: 1.7,
        water: [[7, 15, 14, 18], [1, 9, 3, 13], [16, 4, 18, 7]],
        shape: function (h) { rampY(h, 0.28, 0.05); sideHill(h, 0.08, 0.3) }
      }),
      dune({
        id: "d7", name: "Source", par: 5, cols: 20, rows: 24,
        pts: [[3, 21], [3, 16], [16, 16], [16, 10], [4, 10], [4, 4], [12, 4], [12, 2]],
        fair: 1.9, rough: 2.7, apron: 1.6,
        water: [[6, 17, 14, 20], [1, 11, 3, 15], [8, 5, 14, 8]],
        shape: function (h) {
          rampY(h, 0.24, 0.05)
          sideHill(h, 0.12, 0.22)
          mound(h, 18, 13, 1.5, 0.8)
        }
      }),
      dune({
        id: "d8", name: "Path", par: 5, cols: 20, rows: 26,
        pts: [[16, 23], [16, 18], [4, 18], [4, 12], [16, 12], [16, 6], [7, 6], [7, 2]],
        fair: 1.85, rough: 2.6, apron: 1.5,
        water: [[6, 19, 14, 22], [1, 13, 3, 17], [8, 7, 14, 11]],
        shape: function (h) { rampY(h, 0.3, 0.04); sideHill(h, 0.2, 0.05) }
      }),
      dune({
        id: "d9", name: "Profile", par: 5, cols: 22, rows: 26,
        pts: [[4, 23], [4, 18], [17, 18], [17, 13], [5, 13], [5, 7], [16, 7], [16, 2]],
        fair: 1.8, rough: 2.5, apron: 1.5,
        water: [[7, 19, 15, 22], [1, 14, 3, 17], [8, 8, 15, 12], [1, 3, 4, 6]],
        shape: function (h) {
          rampY(h, 0.32, 0.04)
          sideHill(h, 0.06, 0.26)
          mound(h, 1.2, 10, 1.4, 0.9)
        }
      })
    ]
    return {
      version: 1,
      id: "builtin-dunes",
      name: "Dotfile Dunes",
      author: "OmaPutt",
      windForward: true,
      holes: holes
    }
  }

  var BUILTINS = [hyprlinks(), tiling(), dunes()]

  function byId(id) {
    for (var i = 0; i < BUILTINS.length; i++) if (BUILTINS[i].id === id) return BUILTINS[i]
    return null
  }

  return {
    COURSE_NAME_HYPRLINKS: COURSE_NAME_HYPRLINKS,
    builtins: function () { return BUILTINS },
    byId: byId,
    emptyHole: emptyHole,
    holeFromMap: holeFromMap
  }
})()
if (typeof module !== "undefined") module.exports = OmaCourses
