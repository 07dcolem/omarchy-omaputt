import QtQuick
import QtQuick.Window
import "../../js/Engine.js" as EngineJs
import "../../js/Course.js" as CourseJs
import "../../js/Courses.js" as CoursesJs
import "../../js/Rules.js" as RulesJs
import "../../js/Session.js" as SessionJs
import "../../js/Palette.js" as PaletteJs
import "../../js/Layout.js" as LayoutJs

// Offscreen. Play zoom maps a stage point through the layer, Z is ignored
// on the panel, and the panel card matches the hole with no side gutter.
Window {
    id: root
    width: 800
    height: 600
    visible: true
    color: "black"
    title: "OmaPutt zoom"

    property int exitCode: 1
    property string detail: "FAIL zoom not ready"
    property bool noted: false

    function note(code, text) {
        if (noted)
            return
        noted = true
        exitCode = code
        detail = text
    }

    function gamePath() {
        var args = Qt.application.arguments
        for (var i = 0; i < args.length; i++) {
            if (args[i] === "--" && i + 1 < args.length)
                return args[i + 1]
        }
        return "../../GameView.qml"
    }

    function key(code) {
        return {
            key: code,
            modifiers: 0,
            text: "",
            isAutoRepeat: false,
            accepted: false
        }
    }

    function check(view, api, world) {
        view.active = false
        view.hostName = "window"
        view.pull()
        if (view.playZoomOn)
            return "zoom starts on"
        if (view.screenName !== "play")
            return "screen " + view.screenName

        view.hostName = "panel"
        view.handleKey(key(Qt.Key_Z))
        if (view.playZoomOn)
            return "panel accepted Z"

        view.hostName = "window"
        view.handleKey(key(Qt.Key_Z))
        view.pull()
        if (!view.playZoomOn || Math.abs(view.playZoom - 2) > 0.001)
            return "Z zoom " + view.playZoomOn + " " + view.playZoom
        var help = view.helpFor("play", "")
        if (help.indexOf("Z zooms") < 0 || help.indexOf("P pauses") < 0)
            return "help zoom"

        view.snapPlayCamera(40, 30)
        var stage = view.stageFrame()
        var layer = view.layerFrame()
        if (Math.abs(layer.scale - 2) > 0.001)
            return "scale " + layer.scale
        var expect = LayoutJs.OmaLayout.layerOrigin(stage.w, stage.h, layer.w, layer.h, 2, 40, 30)
        if (Math.abs(layer.x - expect.x) > 0.6 || Math.abs(layer.y - expect.y) > 0.6)
            return "layer " + layer.x + "," + layer.y + " want " + expect.x + "," + expect.y

        var bx = layer.x + view.ballX * view.tile * layer.scale
        var by = layer.y + view.ballY * view.tile * layer.scale
        var zero = view.aimDelta(bx, by)
        if (Math.abs(zero.dx) > 0.05 || Math.abs(zero.dy) > 0.05)
            return "ball delta " + zero.dx + "," + zero.dy
        var delta = view.aimDelta(bx + 36, by - 15)
        if (Math.abs(delta.dx - 36) > 0.05 || Math.abs(delta.dy + 15) > 0.05)
            return "offset delta " + delta.dx + "," + delta.dy
        api.aimFromDrag(world, delta.dx, delta.dy)
        var ang = Math.atan2(-delta.dy, -delta.dx)
        if (Math.abs(world.aim.angle - ang) > 0.001)
            return "aim angle " + world.aim.angle + " want " + ang

        view.handleKey(key(Qt.Key_Plus))
        if (Math.abs(view.playZoom - 2.25) > 0.001)
            return "plus " + view.playZoom
        view.handleKey(key(Qt.Key_Minus))
        if (Math.abs(view.playZoom - 2) > 0.001)
            return "minus " + view.playZoom

        api.toggleTerrain(world)
        view.pull()
        if (!view.playZoomOn || Math.abs(view.layerFrame().scale - 1) > 0.001)
            return "terrain scale " + view.layerFrame().scale + " on " + view.playZoomOn
        api.toggleTerrain(world)
        view.pull()
        if (!view.playZoomOn || Math.abs(view.layerFrame().scale - 2) > 0.001)
            return "terrain restore " + view.layerFrame().scale

        var closed = 0
        view.closeRequested.connect(function () { closed++ })
        api.setOverlay(world, "pause")
        view.pull()
        if (view.overlayName !== "pause")
            return "pause " + view.overlayName
        view.handleKey(key(Qt.Key_Escape))
        view.pull()
        if (view.playZoomOn || view.overlayName !== "pause" || closed !== 0)
            return "esc zoom on " + view.playZoomOn + " overlay " + view.overlayName + " closed " + closed
        if (Math.abs(view.layerFrame().scale - 1) > 0.001)
            return "esc scale " + view.layerFrame().scale
        view.handleKey(key(Qt.Key_Escape))
        view.pull()
        if (view.overlayName !== "" || closed !== 0)
            return "esc overlay " + view.overlayName + " closed " + closed
        view.handleKey(key(Qt.Key_Escape))
        if (closed !== 1)
            return "esc surface " + closed

        view.hostName = "panel"
        view.frameLeft = 16
        view.frameRight = 16
        view.frameTop = 16
        view.frameBottom = 16
        view.fitScreenW = 1920
        view.fitScreenH = 1080
        view.fitCapW = 0
        view.fitCapH = 0
        view.pull()
        var fit = LayoutJs.OmaLayout.panelContent({
            cols: view.cols,
            rows: view.rows,
            haveHole: true,
            screenW: 1920,
            screenH: 1080,
            maxW: 0,
            maxH: 0,
            frameLeft: 16,
            frameRight: 16,
            frameTop: 16,
            frameBottom: 16
        })
        if (view.panelNeedWidth !== fit.contentWidth || view.panelNeedHeight !== fit.contentHeight)
            return "need " + view.panelNeedWidth + "x" + view.panelNeedHeight + " want " + fit.contentWidth + "x" + fit.contentHeight
        view.width = fit.contentWidth - 32
        view.height = fit.contentHeight - 32 - LayoutJs.OmaLayout.LOGO
        var fitted = view.stageFrame()
        var field = view.layerFrame()
        var gutter = fitted.w - field.w
        if (gutter < -0.5 || gutter > 2)
            return "gutter " + gutter + " stage " + fitted.w + " field " + field.w + " " + view.cols + "x" + view.rows
        return ""
    }

    function adopt(comp) {
        if (comp.status === Component.Loading)
            return
        if (comp.status !== Component.Ready) {
            root.note(1, "FAIL zoom " + comp.errorString())
            return
        }
        var api = SessionJs.OmaSession.bind({
            engine: EngineJs.OmaEngine,
            course: CourseJs.OmaCourse,
            rules: RulesJs.OmaRules,
            courses: CoursesJs.OmaCourses
        })
        var world = api.create()
        api.startId(world, "builtin-hyprlinks", 1)
        var colors = PaletteJs.OmaPalette.derive({
            background: "#1a1b26",
            foreground: "#a9b1d6",
            accent: "#7aa2f7",
            muted: "#414868",
            urgent: "#f7768e",
            warning: "#e0af68"
        })
        var obj = comp.createObject(root, { "width": root.width, "height": root.height })
        if (obj === null) {
            root.note(1, "FAIL zoom create " + comp.errorString())
            return
        }
        obj.world = world
        obj.api = api
        obj.colors = colors
        obj.allowEditor = true
        obj.hostName = "window"
        obj.active = false
        obj.forceActiveFocus()
        var problem = ""
        try {
            problem = root.check(obj, api, world)
        } catch (err) {
            problem = String(err)
        }
        if (problem)
            root.note(1, "FAIL zoom " + problem)
        else
            root.note(0, "PASS zoom " + obj.cols + "x" + obj.rows + " panel " + obj.panelNeedWidth + "x" + obj.panelNeedHeight)
    }

    Timer {
        interval: 600
        running: true
        repeat: false
        onTriggered: {
            console.log(root.detail)
            Qt.exit(root.exitCode)
        }
    }

    Component.onCompleted: {
        try {
            var comp = Qt.createComponent(root.gamePath())
            if (comp.status === Component.Loading)
                comp.statusChanged.connect(function () { root.adopt(comp) })
            else
                root.adopt(comp)
        } catch (err) {
            root.note(1, "FAIL zoom " + err)
        }
    }
}
