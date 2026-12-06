import QtQuick
import QtQuick.Window
import "../../js/Engine.js" as EngineJs
import "../../js/Course.js" as CourseJs
import "../../js/Courses.js" as CoursesJs
import "../../js/Rules.js" as RulesJs
import "../../js/Session.js" as SessionJs
import "../../js/Palette.js" as PaletteJs

// Tab leaves every editor field. Return commits and moves on.
// Space or Return on Save writes the course.
Window {
    id: root
    width: 900
    height: 800
    visible: true
    color: "black"
    title: "OmaPutt editor keys"

    property int exitCode: 1
    property string detail: "FAIL editor not ready"
    property bool noted: false
    property var view: null
    property var world: null
    property int phase: 0
    property int steps: 0
    property int closed: 0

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

    function key(code, mods) {
        return {
            key: code,
            modifiers: mods || 0,
            text: code === Qt.Key_Tab ? "\t" : "",
            isAutoRepeat: false,
            accepted: false
        }
    }

    function ready(view) {
        var items = view.focusables()
        var lines = 0
        var save = false
        for (var i = 0; i < items.length; i++) {
            if (items[i].objectName === "line")
                lines++
            if (items[i].label === "Save")
                save = true
        }
        return lines >= 3 && save
    }

    Timer {
        interval: 30
        repeat: true
        running: root.view !== null && !root.noted
        onTriggered: {
            var view = root.view
            var world = root.world
            if (!view || !world)
                return
            root.steps++
            if (root.steps > 80) {
                root.note(1, "FAIL editor timeout phase " + root.phase)
                return
            }
            if (root.phase === 0) {
                if (!root.ready(view) || view.screenName !== "editor")
                    return
                view.forceActiveFocus()
                view.handleKey(root.key(Qt.Key_Tab))
                var line = view.controlFocused()
                if (!line || line.objectName !== "line" || line.placeholderText !== "Course name") {
                    root.note(1, "FAIL editor first field " + (line ? line.placeholderText : "none"))
                    return
                }
                view.handleKey(root.key(Qt.Key_Escape))
                if (root.closed !== 0) {
                    root.note(1, "FAIL editor esc closed the surface")
                    return
                }
                if (view.controlFocused()) {
                    root.note(1, "FAIL editor esc stayed in " + view.controlFocused().objectName)
                    return
                }
                view.handleKey(root.key(Qt.Key_Tab))
                view.handleKey(root.key(Qt.Key_Return))
                var next = view.controlFocused()
                if (!next || next.placeholderText !== "Hole name") {
                    root.note(1, "FAIL editor return stayed in " + (next ? next.placeholderText : "none"))
                    return
                }
                root.phase = 1
                root.steps = 0
                return
            }
            var held = view.controlFocused()
            if (held && held.label === "Save") {
                view.handleKey(root.key(Qt.Key_Return))
                view.pull()
                if (view.statusLine !== "Saved") {
                    root.note(1, "FAIL editor status " + view.statusLine)
                    return
                }
                if (!world.customs || world.customs.length !== 1) {
                    root.note(1, "FAIL editor customs " + (world.customs ? world.customs.length : "null"))
                    return
                }
                if (world.editor.dirty) {
                    root.note(1, "FAIL editor still dirty")
                    return
                }
                root.note(0, "PASS editor save")
                return
            }
            view.handleKey(root.key(Qt.Key_Tab))
        }
    }

    Timer {
        interval: 8000
        running: true
        repeat: false
        onTriggered: {
            if (!root.noted)
                root.note(1, "FAIL editor hung")
            console.log(root.detail)
            Qt.exit(root.exitCode)
        }
    }

    function adopt(comp) {
        if (comp.status === Component.Loading)
            return
        if (comp.status !== Component.Ready) {
            root.note(1, "FAIL editor " + comp.errorString())
            return
        }
        var api = SessionJs.OmaSession.bind({
            engine: EngineJs.OmaEngine,
            course: CourseJs.OmaCourse,
            rules: RulesJs.OmaRules,
            courses: CoursesJs.OmaCourses
        })
        var world = api.create()
        world.allowEditor = true
        api.openEditorNew(world)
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
            root.note(1, "FAIL editor create " + comp.errorString())
            return
        }
        obj.closeRequested.connect(function () { root.closed++ })
        root.world = world
        root.view = obj
        obj.world = world
        obj.api = api
        obj.colors = colors
        obj.allowEditor = true
        obj.hostName = "window"
        obj.fontFamily = "sans-serif"
        obj.active = true
        obj.pull()
    }

    Component.onCompleted: {
        try {
            var comp = Qt.createComponent(root.gamePath())
            if (comp.status === Component.Loading)
                comp.statusChanged.connect(function () { root.adopt(comp) })
            else
                root.adopt(comp)
        } catch (err) {
            root.note(1, "FAIL editor " + err)
        }
    }
}
