import QtQuick
import QtQuick.Window
import "../../js/Engine.js" as EngineJs
import "../../js/Course.js" as CourseJs
import "../../js/Courses.js" as CoursesJs
import "../../js/Rules.js" as RulesJs
import "../../js/Session.js" as SessionJs
import "../../js/Palette.js" as PaletteJs

// Keys only, offscreen. Hyprlinks hole 1, seed 1: one Space tap must charge
// before any tick, then two putts reach the cup, then N opens hole 2.
Window {
    id: root
    width: 800
    height: 600
    visible: true
    color: "black"
    title: "OmaPutt play"

    property int exitCode: 1
    property string detail: "FAIL play not ready"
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

    function play(view, api, world) {
        view.active = false
        view.pull()
        if (world.sim.phase !== "aim" || world.sim.strokes !== 0 || world.aim.power !== 0)
            return "start phase " + world.sim.phase + " strokes " + world.sim.strokes + " power " + world.aim.power

        // A tap that never spans a frame still has to move the meter.
        view.handleKey(key(Qt.Key_Space))
        if (!(world.aim.power > 0.1) || world.aim.active !== true)
            return "tap power " + world.aim.power + " active " + world.aim.active
        api.setCharging(world, false)
        view.pull()
        if (!(view.aimPower > 0.1) || view.aimActive !== true || view.phaseName !== "aim")
            return "after tap view power " + view.aimPower + " active " + view.aimActive + " phase " + view.phaseName

        view.handleKey(key(Qt.Key_R))
        view.pull()
        if (world.sim.strokes !== 0 || world.aim.power !== 0 || world.sim.phase !== "aim")
            return "reset strokes " + world.sim.strokes + " power " + world.aim.power + " phase " + world.sim.phase

        function arrows(n) {
            var which = n < 0 ? Qt.Key_Left : Qt.Key_Right
            var count = n < 0 ? -n : n
            for (var i = 0; i < count; i++)
                view.handleKey(key(which))
        }
        function taps(n) {
            for (var i = 0; i < n; i++) {
                view.handleKey(key(Qt.Key_Space))
                api.setCharging(world, false)
            }
        }
        function settle() {
            var guard = 0
            while ((world.sim.phase === "rolling" || world.sim.phase === "hazard" || (world.sim.phase === "sunk" && !world.overlay)) && guard < 900) {
                view.pull()
                guard++
            }
            return guard
        }

        arrows(-2)
        taps(4)
        view.pull()
        if (view.phaseName !== "aim" || view.strokes !== 0 || !(view.aimPower > 0.4) || view.aimActive !== true)
            return "charge1 phase " + view.phaseName + " strokes " + view.strokes + " power " + view.aimPower
        view.handleKey(key(Qt.Key_Return))
        if (world.sim.strokes !== 1 || world.sim.phase !== "rolling")
            return "putt1 strokes " + world.sim.strokes + " phase " + world.sim.phase
        var frames1 = settle()
        if (world.sim.strokes !== 1 || world.sim.phase !== "aim" || world.overlay !== "" || view.phaseName !== "aim" || view.strokes !== 1)
            return "stop1 strokes " + world.sim.strokes + " phase " + world.sim.phase + " overlay " + world.overlay + " frames " + frames1

        arrows(2)
        taps(5)
        view.pull()
        if (view.phaseName !== "aim" || view.strokes !== 1 || !(view.aimPower > 0.5))
            return "charge2 phase " + view.phaseName + " strokes " + view.strokes + " power " + view.aimPower
        view.handleKey(key(Qt.Key_Return))
        if (world.sim.strokes !== 2 || world.sim.phase !== "rolling")
            return "putt2 strokes " + world.sim.strokes + " phase " + world.sim.phase
        var frames2 = settle()
        if (world.sim.strokes !== 2 || world.sim.phase !== "sunk" || world.overlay !== "hole" || view.overlayName !== "hole")
            return "stop2 strokes " + world.sim.strokes + " phase " + world.sim.phase + " overlay " + world.overlay + " view " + view.overlayName + " frames " + frames2
        var summary = RulesJs.OmaRules.strokeLabel(view.strokes) + ", par " + view.par
        if (summary !== "2 strokes, par " + view.par)
            return "label " + summary
        if (view.holeSummary.indexOf(summary) !== 0)
            return "summary " + view.holeSummary
        if (view.holeSummary.indexOf("1 strokes") >= 0)
            return "plural summary " + view.holeSummary
        var help = view.helpFor("play", "")
        if (help.indexOf("P pauses") < 0 || help.indexOf("P or Esc") >= 0)
            return "help keys"

        view.handleKey(key(Qt.Key_N))
        view.pull()
        if (world.holeIndex !== 1 || world.sim.strokes !== 0 || world.sim.phase !== "aim" || world.overlay !== "")
            return "next hole " + world.holeIndex + " strokes " + world.sim.strokes + " phase " + world.sim.phase + " overlay " + world.overlay
        if (view.holeNumber !== 2 || view.strokes !== 0 || view.phaseName !== "aim" || view.holeName !== "Sidehill")
            return "next view hole " + view.holeNumber + " strokes " + view.strokes + " phase " + view.phaseName + " name " + view.holeName

        // Ace on the next hole: singular wording, and confetti stays behind the buttons.
        world.sim.phase = "sunk"
        world.sim.strokes = 1
        world.sinkT = 0
        world.holeShown = false
        world.overlay = ""
        world.cheer = null
        world.cheerBits = []
        world.holeWord = ""
        world.particles = []
        var aceGuard = 0
        while (world.overlay !== "hole" && aceGuard < 40) {
            view.pull()
            aceGuard++
        }
        if (world.overlay !== "hole")
            return "ace overlay " + world.overlay + " frames " + aceGuard
        if (view.holeSummary.indexOf("1 stroke, par " + view.par) !== 0)
            return "ace summary " + view.holeSummary
        if (view.holeSummary.indexOf("1 strokes") >= 0)
            return "ace plural " + view.holeSummary
        if (!view.cheerBits || view.cheerBits.length < 1)
            return "ace bits"
        var card = root.findName(view, "menuCard", 0)
        var cheerAt = root.childIndex(card, "cheerLayer")
        var listAt = root.childIndex(card, "menuList")
        var pinAt = root.childIndex(card, "pinCol")
        if (cheerAt < 0 || listAt < 0 || pinAt < 0 || cheerAt > listAt || cheerAt > pinAt)
            return "cheer stack " + cheerAt + " " + listAt + " " + pinAt
        var layer = root.findName(view, "cheerLayer", 0)
        if (!layer || layer.clip !== true || layer.enabled !== false)
            return "cheer clip"
        var bit = root.findBit(layer, 0)
        if (!bit)
            return "cheer bit missing"
        if (bit.enabled !== false)
            return "cheer bit enabled"
        view.focusFirst()
        var held = view.controlFocused()
        if (!held || held.menuId !== "next") {
            var rows = view.menuScroll || []
            if (!rows.length || rows[0].id !== "next" || (held && held.menuId && held.menuId !== "next"))
                return "hole focus " + (held ? held.menuId : "none")
        }
        return ""
    }

    function findName(node, name, depth) {
        if (!node || depth > 8)
            return null
        if (node.objectName === name)
            return node
        var kids = node.children || []
        for (var i = 0; i < kids.length; i++) {
            var hit = findName(kids[i], name, depth + 1)
            if (hit)
                return hit
        }
        return null
    }

    function childIndex(node, name) {
        var kids = node ? (node.children || []) : []
        for (var i = 0; i < kids.length; i++) {
            if (kids[i] && kids[i].objectName === name)
                return i
        }
        return -1
    }

    function findBit(node, depth) {
        if (!node || depth > 8)
            return null
        var kids = node.children || []
        for (var i = 0; i < kids.length; i++) {
            var child = kids[i]
            if (child && child.width === 7 && child.height === 7)
                return child
            var hit = findBit(child, depth + 1)
            if (hit)
                return hit
        }
        return null
    }

    function adopt(comp) {
        if (comp.status === Component.Loading)
            return
        if (comp.status !== Component.Ready) {
            root.note(1, "FAIL play " + comp.errorString())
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
            root.note(1, "FAIL play create " + comp.errorString())
            return
        }
        obj.world = world
        obj.api = api
        obj.colors = colors
        obj.allowEditor = false
        obj.hostName = "window"
        obj.active = false
        obj.forceActiveFocus()
        var problem = ""
        try {
            problem = root.play(obj, api, world)
        } catch (err) {
            problem = String(err)
        }
        if (problem)
            root.note(1, "FAIL play " + problem)
        else
            root.note(0, "PASS play hole " + obj.holeName + " strokes " + world.scores[0])
    }

    Timer {
        interval: 400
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
            root.note(1, "FAIL play " + err)
        }
    }
}
