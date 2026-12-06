import QtQuick
import QtQuick.Window
import "../../js/Engine.js" as EngineJs
import "../../js/Course.js" as CourseJs
import "../../js/Courses.js" as CoursesJs
import "../../js/Rules.js" as RulesJs
import "../../js/Session.js" as SessionJs
import "../../js/Palette.js" as PaletteJs

// A fresh window has no loaded course. Edit a copy still shows, and it uses
// the last course. The panel does not offer it.
Window {
    id: root
    width: 480
    height: 400
    visible: true
    color: "black"
    title: "OmaPutt picker"

    property int exitCode: 1
    property string detail: "FAIL picker not ready"
    property bool noted: false
    property int phase: 0
    property var api: null
    property var fresh: null
    property var panel: null
    property var locked: null
    property var custom: null
    property var picked: null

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

    function pinIds(view) {
        var out = []
        var pin = view && view.menuPin ? view.menuPin : []
        for (var i = 0; i < pin.length; i++)
            out.push(pin[i].id)
        return out.join(",")
    }

    function make(comp, world, host, editor) {
        var obj = comp.createObject(root, { "width": root.width, "height": root.height })
        if (!obj)
            return null
        obj.world = world
        obj.api = root.api
        obj.colors = PaletteJs.OmaPalette.derive({
            background: "#1a1b26",
            foreground: "#a9b1d6",
            accent: "#7aa2f7",
            muted: "#414868",
            urgent: "#f7768e",
            warning: "#e0af68"
        })
        obj.allowEditor = editor
        obj.hostName = host
        obj.fontFamily = "sans-serif"
        obj.active = true
        obj.pull()
        return obj
    }

    Timer {
        interval: 40
        repeat: true
        running: root.fresh !== null && !root.noted
        onTriggered: {
            if (root.phase === 0) {
                if (root.pinIds(root.fresh) !== "new,edit,settings") {
                    root.note(1, "FAIL picker fresh pins " + root.pinIds(root.fresh))
                    return
                }
                if (root.fresh.courseId) {
                    root.note(1, "FAIL picker fresh course " + root.fresh.courseId)
                    return
                }
                if (root.pinIds(root.panel) !== "settings") {
                    root.note(1, "FAIL picker panel pins " + root.pinIds(root.panel))
                    return
                }
                if (root.pinIds(root.locked) !== "settings") {
                    root.note(1, "FAIL picker locked pins " + root.pinIds(root.locked))
                    return
                }
                if (root.pinIds(root.custom) !== "new,edit,settings") {
                    root.note(1, "FAIL picker custom pins " + root.pinIds(root.custom))
                    return
                }
                root.phase = 1
                return
            }
            if (!root.fresh.world.course)
                root.fresh.act("edit")
            if (root.fresh.screenName !== "editor" || !root.fresh.world.course) {
                root.note(1, "FAIL picker fresh edit " + root.fresh.screenName)
                return
            }
            if (root.fresh.world.course.name !== "Hyprlinks copy") {
                root.note(1, "FAIL picker fresh name " + root.fresh.world.course.name)
                return
            }
            if (String(root.fresh.world.course.id).indexOf("builtin-") === 0) {
                root.note(1, "FAIL picker fresh id " + root.fresh.world.course.id)
                return
            }
            root.custom.act("edit")
            if (root.custom.screenName !== "editor" || !root.custom.world.course
                    || root.custom.world.course.id !== "nightnine001") {
                root.note(1, "FAIL picker custom " + (root.custom.world.course ? root.custom.world.course.id : "none"))
                return
            }
            root.picked.focusMenuStep(1)
            root.picked.act("edit")
            if (!root.picked.world.course || root.picked.world.course.name !== "The Tiling Links copy") {
                root.note(1, "FAIL picker selected " + (root.picked.world.course ? root.picked.world.course.name : "none"))
                return
            }
            root.note(0, "PASS picker")
        }
    }

    Timer {
        interval: 8000
        running: true
        repeat: false
        onTriggered: {
            if (!root.noted)
                root.note(1, "FAIL picker hung")
            console.log(root.detail)
            Qt.exit(root.exitCode)
        }
    }

    Component.onCompleted: {
        try {
            var comp = Qt.createComponent(root.gamePath())
            if (comp.status !== Component.Ready) {
                root.note(1, "FAIL picker load " + comp.errorString())
                return
            }
            root.api = SessionJs.OmaSession.bind({
                engine: EngineJs.OmaEngine,
                course: CourseJs.OmaCourse,
                rules: RulesJs.OmaRules,
                courses: CoursesJs.OmaCourses
            })
            var freshWorld = root.api.create()
            var panelWorld = root.api.create()
            var lockedWorld = root.api.create()
            var customWorld = root.api.create()
            customWorld.customs.push({
                version: 1,
                id: "nightnine001",
                name: "Night Nine",
                author: "You",
                windForward: false,
                holes: [CoursesJs.OmaCourses.emptyHole(1)]
            })
            customWorld.settings.lastCourse = "nightnine001"
            var pickedWorld = root.api.create()
            root.fresh = root.make(comp, freshWorld, "window", true)
            root.panel = root.make(comp, panelWorld, "panel", true)
            root.locked = root.make(comp, lockedWorld, "window", false)
            root.custom = root.make(comp, customWorld, "fullscreen", true)
            root.picked = root.make(comp, pickedWorld, "window", true)
            if (!root.fresh || !root.panel || !root.locked || !root.custom || !root.picked)
                root.note(1, "FAIL picker create")
        } catch (err) {
            root.note(1, "FAIL picker " + err)
        }
    }
}
