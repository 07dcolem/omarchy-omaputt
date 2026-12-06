import QtQuick
import QtQuick.Window
import "../../js/Engine.js" as EngineJs
import "../../js/Course.js" as CourseJs
import "../../js/Courses.js" as CoursesJs
import "../../js/Rules.js" as RulesJs
import "../../js/Session.js" as SessionJs
import "../../js/Palette.js" as PaletteJs
import "../../js/Motion.js" as MotionJs
import "../../js/Intro.js" as IntroJs

// Course intro, offscreen, at the panel size. Animations stay on.
Window {
    id: root
    width: 800
    height: 700
    visible: true
    color: "black"
    title: "OmaPutt course intro"

    property int exitCode: 1
    property string detail: "FAIL intro not ready"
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

    function findName(node, name, depth) {
        if (!node || depth > 10)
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

    function run(view, api, world) {
        view.active = false
        view.hostName = "panel"
        view.reduceMotion = false
        view.animationsOn = true
        world.settings.animations = true
        world.reduceMotion = false
        view.pull()
        if (view.screenName !== "picker")
            return "picker " + view.screenName
        api.startId(world, "builtin-hyprlinks", 1)
        view.pull()
        if (!world.intro || !world.intro.effect)
            return "no intro"
        if (!view.introOn)
            return "introOn"
        if (view.screenName !== "play")
            return "screen " + view.screenName
        if (!view.menuClosing)
            return "menu did not close under the intro"
        var layer = root.findName(view, "introLayer", 0)
        var canvas = root.findName(view, "introCanvas", 0)
        if (!layer || !layer.visible)
            return "intro layer"
        view.width = view.panelNeedWidth
        view.height = view.panelNeedHeight
        var needW = view.panelNeedWidth
        var needH = view.panelNeedHeight
        var viewW = view.width
        var viewH = view.height
        view.pull()
        if (!world.intro || !view.introOn || !layer.visible)
            return "intro dropped on resize"
        if (canvas.width < 40 || canvas.height < 40)
            return "canvas " + canvas.width + "x" + canvas.height
        if (view.introTitleText !== world.course.name)
            return "title " + view.introTitleText
        if (world.intro.sub.indexOf("9 holes") < 0 || world.intro.sub.indexOf("par ") < 0)
            return "sub " + world.intro.sub
        if (view.introSubText !== world.intro.sub)
            return "sub paint " + view.introSubText
        if (!view.introModel || !view.introModel.title || view.introModel.title.length < 4)
            return "frame"
        for (var i = 0; i < 8; i++)
            view.pull()
        if (view.panelNeedWidth !== needW || view.panelNeedHeight !== needH)
            return "panel size " + view.panelNeedWidth + "x" + view.panelNeedHeight
        if (view.width !== viewW || view.height !== viewH)
            return "view size " + view.width + "x" + view.height
        if (!world.intro)
            return "intro ended during the size check"
        var angle = world.aim.angle
        var power = world.aim.power
        var overlay = world.overlay
        view.handleKey(root.key(Qt.Key_Left))
        if (world.intro)
            return "skip left the intro"
        if (world.aim.angle !== angle || world.aim.power !== power || world.overlay !== overlay)
            return "skip acted angle " + world.aim.angle + " power " + world.aim.power + " overlay " + world.overlay
        view.handleKey(root.key(Qt.Key_Left))
        if (world.aim.angle === angle)
            return "aim did not move after the skip"
        api.startId(world, "builtin-hyprlinks", 2)
        view.pull()
        if (!world.intro)
            return "second intro missing"
        var guard = 0
        while (world.intro && guard < 240) {
            view.pull()
            guard++
        }
        if (world.intro)
            return "intro stuck after " + guard + " pulls"
        if (world.overlay)
            return "overlay after intro " + world.overlay
        view.handleKey(root.key(Qt.Key_Space))
        if (!(world.aim.power > 0.1) || world.aim.active !== true)
            return "space power " + world.aim.power + " active " + world.aim.active
        api.startId(world, "builtin-hyprlinks", 3)
        view.pull()
        if (!world.intro || !view.introOn)
            return "third intro"
        view.active = true
        if (!world.intro || !view.introOn)
            return "becoming active cleared the intro"
        view.active = false
        if (world.intro || view.introOn)
            return "inactive left the intro"
        view.active = true
        view.pull()
        if (world.intro || view.introOn)
            return "intro came back"
        view.active = false
        return ""
    }

    function adopt(comp) {
        if (comp.status === Component.Loading)
            return
        if (comp.status !== Component.Ready) {
            root.note(1, "FAIL intro " + comp.errorString())
            return
        }
        var api = SessionJs.OmaSession.bind({
            engine: EngineJs.OmaEngine,
            course: CourseJs.OmaCourse,
            rules: RulesJs.OmaRules,
            courses: CoursesJs.OmaCourses,
            motion: MotionJs.OmaMotion,
            intro: IntroJs.OmaIntro
        })
        var world = api.create()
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
            root.note(1, "FAIL intro create " + comp.errorString())
            return
        }
        obj.world = world
        obj.api = api
        obj.colors = colors
        obj.allowEditor = false
        obj.hostName = "panel"
        obj.active = false
        obj.forceActiveFocus()
        var problem = ""
        try {
            problem = root.run(obj, api, world)
        } catch (err) {
            problem = String(err)
        }
        if (problem)
            root.note(1, "FAIL intro " + problem)
        else
            root.note(0, "PASS intro " + world.course.name)
    }

    Timer {
        interval: 8000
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
            root.note(1, "FAIL intro " + err)
        }
    }
}
