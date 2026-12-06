import QtQuick
import QtQuick.Window
import "../../js/Engine.js" as EngineJs
import "../../js/Course.js" as CourseJs
import "../../js/Courses.js" as CoursesJs
import "../../js/Rules.js" as RulesJs
import "../../js/Session.js" as SessionJs
import "../../js/Palette.js" as PaletteJs

Window {
    id: root
    width: 800
    height: 600
    visible: true
    color: "black"
    title: "OmaPutt smoke"

    property var view: null
    property int exitCode: 1
    property string detail: "FAIL smoke not ready"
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

    function adopt(comp) {
        if (comp.status === Component.Loading)
            return
        if (comp.status !== Component.Ready) {
            root.note(1, "FAIL smoke " + comp.errorString())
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
            root.note(1, "FAIL smoke create " + comp.errorString())
            return
        }
        root.view = obj
        obj.world = world
        obj.api = api
        obj.colors = colors
        obj.allowEditor = false
        obj.hostName = "panel"
        obj.active = true
        obj.forceActiveFocus()
        var before = world.sim.strokes
        obj.handleKey({
            key: Qt.Key_Space,
            modifiers: 0,
            text: "",
            isAutoRepeat: false,
            accepted: false
        })
        obj.pull()
        api.setCharging(world, false)
        obj.handleKey({
            key: Qt.Key_Return,
            modifiers: 0,
            text: "",
            isAutoRepeat: false,
            accepted: false
        })
        obj.pull()
        var named = obj.holeName && obj.holeName.length > 0
        if (!(world.sim.strokes > before && obj.strokes > before && named && obj.width > 0)) {
            root.note(1, "FAIL smoke width " + obj.width + " strokes " + world.sim.strokes + " view " + obj.strokes + " hole " + obj.holeName)
            return
        }
        thief.forceActiveFocus()
        obj.active = false
        obj.active = true
        if (!obj.activeFocus) {
            root.note(1, "FAIL smoke focus after show")
            return
        }
        obj.handleKey({
            key: Qt.Key_P,
            modifiers: 0,
            text: "",
            isAutoRepeat: false,
            accepted: false
        })
        obj.pull()
        if (obj.overlayName !== "pause") {
            root.note(1, "FAIL smoke key after show " + obj.overlayName)
            return
        }
        root.note(0, "PASS smoke strokes " + obj.strokes + " hole " + obj.holeName + " width " + obj.width)
    }

    Item {
        id: thief
        width: 4
        height: 4
        focus: true
    }

    Timer {
        interval: 700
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
            root.note(1, "FAIL smoke " + err)
        }
    }
}
