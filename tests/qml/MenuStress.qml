import QtQuick
import QtQuick.Window
import "../../js/Engine.js" as EngineJs
import "../../js/Course.js" as CourseJs
import "../../js/Courses.js" as CoursesJs
import "../../js/Rules.js" as RulesJs
import "../../js/Session.js" as SessionJs
import "../../js/Palette.js" as PaletteJs
import "../../js/Motion.js" as MotionJs

// Menu stress, offscreen. Rapid Esc / P / Menu / help toggles at random frame
// gaps with the menu pop on, then the course must take input again.
Window {
    id: root
    width: 800
    height: 600
    visible: true
    color: "black"
    title: "OmaPutt menu stress"

    property int exitCode: 1
    property string detail: "FAIL menu stress not ready"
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

    function lcg(seed) {
        var s = seed >>> 0
        return function () {
            s = (Math.imul(s, 1664525) + 1013904223) >>> 0
            return s / 4294967296
        }
    }

    function frames(view, n) {
        for (var i = 0; i < n; i++)
            view.pull()
    }

    function quiet(view, world) {
        frames(view, 80)
        var layer = root.findName(view, "menuLayer", 0)
        var why = ""
        if (world.overlay !== "") why += " overlay=" + world.overlay
        if (view.menuClosing) why += " menuClosing"
        if (view.menuPopOn) why += " menuPopOn"
        if (Math.abs(view.menuScale - 1) > 0.0001 || Math.abs(view.menuOpacity - 1) > 0.0001) why += " pose " + view.menuScale + "/" + view.menuOpacity
        if (view.showMenu) why += " showMenu"
        if (!layer) why += " noLayer"
        else if (layer.visible) why += " blockerVisible"
        if (world.transition) why += " transition"
        return why
    }

    function inputReaches(view, api, world) {
        var before = world.aim.power
        world.aim.power = 0
        world.aim.active = false
        view.handleKey(key(Qt.Key_Space))
        var ok = world.aim.power > 0.1 && world.aim.active === true
        api.setCharging(world, false)
        world.aim.power = before
        var angle = world.aim.angle
        view.handleKey(key(Qt.Key_Left))
        var turned = world.aim.angle !== angle
        view.handleKey(key(Qt.Key_Right))
        return ok && turned
    }

    function run(view, api, world) {
        view.active = false
        view.animationsOn = true
        view.reduceMotion = false
        world.settings.animations = true
        view.pull()
        var layer = root.findName(view, "menuLayer", 0)
        if (!layer) return "no menuLayer"
        var keys = [Qt.Key_Escape, Qt.Key_Escape, Qt.Key_P, Qt.Key_Question, Qt.Key_F1, Qt.Key_Escape]
        var seeds = [1, 7, 42, 2026, 99991]
        for (var s = 0; s < seeds.length; s++) {
            var rnd = root.lcg(seeds[s])
            for (var n = 0; n < 60; n++) {
                var pick = rnd()
                if (pick < 0.12) api.setOverlay(world, "pause")
                else if (pick < 0.2) api.closeOverlay(world)
                else if (pick < 0.26) api.setOverlay(world, "settings")
                else view.handleKey(key(keys[Math.floor(rnd() * keys.length)]))
                // 0..24 frames. A full open is 328 ms, about 20 frames.
                var gap = Math.floor(rnd() * 25)
                if (rnd() < 0.3) gap = 0
                root.frames(view, gap)
                // Interrupted state must never block play for good: the blocker
                // can only be shown while a menu is up or its close pop is running.
                if (!view.showMenu && !view.menuClosing && layer.visible)
                    return "seed " + seeds[s] + " step " + n + " blocker without menu"
                if (view.menuClosing && !view.menuPopOn)
                    return "seed " + seeds[s] + " step " + n + " closing without pop"
            }
            // Close whatever is open the way a player would, then wait it out.
            var guard = 0
            while (world.overlay !== "" && guard++ < 6) {
                view.handleKey(key(Qt.Key_Escape))
                root.frames(view, 2)
            }
            var why = root.quiet(view, world)
            if (why) return "seed " + seeds[s] + " settle:" + why
            if (!root.inputReaches(view, api, world)) return "seed " + seeds[s] + " input blocked"
        }
        // A sunk ball: Esc, Back, Resume, and the help toggle must not strand it.
        api.restartHole(world)
        world.sim.phase = "sunk"
        world.sinkT = 0
        world.holeShown = false
        for (var sk = 0; sk < 4; sk++) api.tick(world, 0.2)
        view.pull()
        if (world.overlay !== "hole") return "hole card did not open"
        view.handleKey(key(Qt.Key_Escape))
        view.pull()
        view.handleKey(key(Qt.Key_Question))
        view.pull()
        view.handleKey(key(Qt.Key_Question))
        view.pull()
        root.frames(view, 40)
        if (world.overlay !== "hole") return "hole card lost after Esc and help, overlay=" + world.overlay
        if (!view.showMenu) return "hole card has no menu rows"
        api.setOverlay(world, "card")
        root.frames(view, 3)
        view.handleKey(key(Qt.Key_Escape))
        root.frames(view, 40)
        if (world.overlay !== "hole") return "scorecard Back stranded the ball, overlay=" + world.overlay
        api.restartHole(world)
        root.frames(view, 40)
        if (world.sim.phase !== "aim") return "retry did not return to aim"
        // The end of the course: Esc on the end card opens the main menu.
        world.holeIndex = world.course.holes.length - 1
        api.restartHole(world)
        world.sim.phase = "sunk"
        world.sinkT = 0
        world.holeShown = false
        for (var fk = 0; fk < 4; fk++) api.tick(world, 0.2)
        api.advance(world)
        root.frames(view, 40)
        if (world.overlay !== "card") return "end card missing, overlay=" + world.overlay
        view.handleKey(key(Qt.Key_Escape))
        root.frames(view, 40)
        if (world.overlay !== "pause" || !view.showMenu) return "Esc on the end card did not open the main menu, overlay=" + world.overlay
        view.handleKey(key(Qt.Key_Escape))
        root.frames(view, 40)
        if (world.overlay !== "pause") return "main menu dismissed at the end, overlay=" + world.overlay
        api.restartHole(world)
        root.frames(view, 40)
        if (world.sim.phase !== "aim") return "retry at the end did not return to aim"
        // Pause open then immediate Esc then immediate reopen, many times, no frames between.
        for (var q = 0; q < 50; q++) {
            api.setOverlay(world, "pause")
            view.pull()
            view.handleKey(key(Qt.Key_Escape))
            view.pull()
            api.setOverlay(world, "pause")
            view.pull()
            view.handleKey(key(Qt.Key_Escape))
        }
        var why2 = root.quiet(view, world)
        if (why2) return "burst settle:" + why2
        if (!root.inputReaches(view, api, world)) return "burst input blocked"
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
            root.note(1, "FAIL menu stress " + comp.errorString())
            return
        }
        var api = SessionJs.OmaSession.bind({
            engine: EngineJs.OmaEngine,
            course: CourseJs.OmaCourse,
            rules: RulesJs.OmaRules,
            courses: CoursesJs.OmaCourses,
            motion: MotionJs.OmaMotion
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
            root.note(1, "FAIL menu stress create " + comp.errorString())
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
            problem = root.run(obj, api, world)
        } catch (err) {
            problem = String(err)
        }
        if (problem)
            root.note(1, "FAIL menu stress " + problem)
        else
            root.note(0, "PASS menu stress " + obj.holeName)
    }

    Timer {
        interval: 1500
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
            root.note(1, "FAIL menu stress " + err)
        }
    }
}
