import QtQuick
import QtQuick.Window
import "../../js/Engine.js" as EngineJs
import "../../js/Course.js" as CourseJs
import "../../js/Courses.js" as CoursesJs
import "../../js/Rules.js" as RulesJs
import "../../js/Session.js" as SessionJs
import "../../js/Palette.js" as PaletteJs

// 100 custom courses must scroll, and the focused row stays on the card.
// The pause menu's last row does too.
Window {
    id: root
    width: 480
    height: 400
    visible: true
    color: "black"
    title: "OmaPutt menus"

    property int exitCode: 1
    property string detail: "FAIL menus not ready"
    property bool noted: false
    property var view: null
    property var api: null
    property var world: null
    property int phase: 0
    property int steps: 0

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

    function inside(item, host) {
        if (!item || !host || host.height < 1)
            return false
        var pos = item.mapToItem(host, 0, 0)
        return pos.y >= -2 && (pos.y + item.height) <= (host.height + 2)
    }

    function down() {
        view.handleKey(key(Qt.Key_Down))
    }

    Timer {
        interval: 40
        repeat: true
        running: root.view !== null && !root.noted
        onTriggered: {
            var view = root.view
            if (!view)
                return
            root.steps++
            if (root.steps > 220) {
                root.note(1, "FAIL menus timeout phase " + root.phase)
                return
            }
            var held = view.controlFocused()
            var card = root.findName(view, "menuCard", 0)
            var list = root.findName(view, "menuList", 0)
            if (root.phase === 0) {
                var word = root.findName(view, "titleWord", 0)
                if (!view.showMenu || !held || !card || !word)
                    return
                if (word.text !== "OmaPutt" || word.font.pixelSize !== 22) {
                    root.note(1, "FAIL menus title " + (word ? word.text : "") + " " + (word ? word.font.pixelSize : 0))
                    return
                }
                root.phase = 1
                root.steps = 0
                return
            }
            if (root.phase === 1) {
                if (held && held.menuPos === 50) {
                    if (!root.inside(held, list)) {
                        root.note(1, "FAIL menus course 50 off the list")
                        return
                    }
                    root.phase = 2
                    return
                }
                root.down()
                return
            }
            if (root.phase === 2) {
                if (held && held.menuId === "settings") {
                    if (!root.inside(held, card)) {
                        root.note(1, "FAIL menus settings off the card")
                        return
                    }
                    view.handleKey(root.key(Qt.Key_Return))
                    view.pull()
                    if (view.overlayName !== "settings") {
                        root.note(1, "FAIL menus settings overlay " + view.overlayName)
                        return
                    }
                    root.api.closeOverlay(root.world)
                    root.api.startId(root.world, "builtin-hyprlinks", 1)
                    view.pull()
                    view.handleKey(root.key(Qt.Key_P))
                    view.pull()
                    if (view.overlayName !== "pause") {
                        root.note(1, "FAIL menus pause " + view.overlayName)
                        return
                    }
                    root.phase = 3
                    root.steps = 0
                    return
                }
                root.down()
                return
            }
            if (!held || held.menuId !== "close") {
                root.down()
                return
            }
            if (!root.inside(held, card)) {
                root.note(1, "FAIL menus close off the card")
                return
            }
            var total = view.menuTotal()
            if (held.menuPos !== total - 1) {
                root.note(1, "FAIL menus close pos " + held.menuPos + " of " + total)
                return
            }
            root.note(0, "PASS menus settings and pause")
        }
    }

    Timer {
        interval: 12000
        running: true
        repeat: false
        onTriggered: {
            if (!root.noted)
                root.note(1, "FAIL menus hung")
            console.log(root.detail)
            Qt.exit(root.exitCode)
        }
    }

    function adopt(comp) {
        if (comp.status === Component.Loading)
            return
        if (comp.status !== Component.Ready) {
            root.note(1, "FAIL menus " + comp.errorString())
            return
        }
        var api = SessionJs.OmaSession.bind({
            engine: EngineJs.OmaEngine,
            course: CourseJs.OmaCourse,
            rules: RulesJs.OmaRules,
            courses: CoursesJs.OmaCourses
        })
        var world = api.create()
        var hole = { par: 2, name: "H" }
        for (var i = 0; i < 100; i++) {
            world.customs.push({
                id: "lane" + i,
                name: "Lane " + i,
                author: "T",
                holes: [hole]
            })
        }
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
            root.note(1, "FAIL menus create " + comp.errorString())
            return
        }
        root.api = api
        root.world = world
        root.view = obj
        obj.world = world
        obj.api = api
        obj.colors = colors
        obj.allowEditor = true
        obj.hostName = "window"
        obj.fontFamily = "sans-serif"
        obj.active = true
        obj.forceActiveFocus()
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
            root.note(1, "FAIL menus " + err)
        }
    }
}
