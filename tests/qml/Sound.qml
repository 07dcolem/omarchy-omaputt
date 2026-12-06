import QtQuick
import QtQuick.Window
import "../stubs/Quickshell/Io/tape.js" as Tape

// Stub Process records argv. SfxProc must stay on the allowlist, cap, and mute.
Window {
    id: root
    width: 640
    height: 480
    visible: true
    color: "black"
    title: "OmaPutt sound"

    property int exitCode: 1
    property string detail: "FAIL sound not ready"
    property bool noted: false
    property int phase: 0
    property var player: null
    property var heard: ({ settings: { muted: true } })
    property var service: null
    property var view: null
    property int signalsBefore: 0
    property double resumeAt: 0
    readonly property string missing: "Sound unavailable (no QtMultimedia, pw-play or paplay)"

    function note(code, text) {
        if (noted)
            return
        noted = true
        exitCode = code
        detail = text
        console.log(text)
        Qt.exit(code)
    }

    function arg(n) {
        var args = Qt.application.arguments
        var at = 0
        for (var i = 0; i < args.length; i++) {
            if (args[i] === "--") {
                at = i + 1
                break
            }
        }
        return at + n < args.length ? args[at + n] : ""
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

    function makePlayer() {
        var comp = Qt.createComponent(root.arg(0))
        if (comp.status !== Component.Ready)
            return null
        // createObject's initial-property map copies JS objects. Assign
        // afterwards so mute changes on this world stay visible.
        var obj = comp.createObject(root)
        if (obj)
            obj.world = root.heard
        return obj
    }

    function argvError(index, bin, leaf) {
        var row = Tape.launchAt(index)
        if (!row || row.length !== 2)
            return "len " + (row ? row.length : -1)
        if (row[0] !== bin)
            return "bin " + row[0]
        var wav = String(row[1])
        if (wav.indexOf("/sounds/" + leaf) < 0)
            return "wav " + wav
        if (wav.indexOf("..") >= 0 || wav.indexOf("file:") >= 0)
            return "path " + wav
        if (wav.charAt(0) !== "/")
            return "rel " + wav
        return ""
    }

    function bothPresent() {
        Tape.clearHook()
        Tape.setPresent("/usr/bin/pw-play", true)
        Tape.setPresent("/usr/bin/paplay", true)
    }

    Timer {
        interval: 40
        repeat: true
        running: !root.noted
        property int ticks: 0
        onTriggered: {
            ticks++
            if (ticks > 250) {
                root.note(1, "FAIL sound timeout phase " + root.phase)
                return
            }
            if (root.resumeAt && Date.now() < root.resumeAt)
                return
            root.resumeAt = 0
            if (root.phase === 0) {
                root.bothPresent()
                root.player = root.makePlayer()
                if (!root.player) {
                    root.note(1, "FAIL sound player")
                    return
                }
                if (root.player.playerBin !== "/usr/bin/pw-play" || !root.player.ready) {
                    root.note(1, "FAIL sound prefer " + root.player.playerBin)
                    return
                }
                var before = Tape.launchCount()
                root.player.play("putt")
                root.player.play("nope")
                root.player.play("../etc/passwd")
                root.player.play("putt.wav")
                root.player.play("honk")
                root.player.play("honk.wav")
                if (Tape.launchCount() !== before) {
                    root.note(1, "FAIL sound muted launch " + Tape.launchCount())
                    return
                }
                root.heard.settings.muted = false
                root.player.play("putt")
                var bad = root.argvError(0, "/usr/bin/pw-play", "putt.wav")
                if (bad || Tape.launchCount() !== 1) {
                    root.note(1, "FAIL sound argv " + bad + " n " + Tape.launchCount())
                    return
                }
                root.player.play("wall")
                root.player.play("sand")
                if (Tape.launchCount() !== 2) {
                    root.note(1, "FAIL sound cap " + Tape.launchCount())
                    return
                }
                if (root.argvError(1, "/usr/bin/pw-play", "wall.wav")) {
                    root.note(1, "FAIL sound wall")
                    return
                }
                root.phase = 1
                return
            }
            if (root.phase === 1) {
                root.player.silence()
                if (Tape.signalCount() < 1) {
                    root.note(1, "FAIL sound silence")
                    return
                }
                Tape.resetLog()
                root.player.play("tick")
                root.player.play("tick")
                if (Tape.launchCount() !== 1) {
                    root.note(1, "FAIL sound throttle " + Tape.launchCount())
                    return
                }
                root.resumeAt = Date.now() + 90
                root.phase = 2
                return
            }
            if (root.phase === 2) {
                root.player.play("tick")
                if (Tape.launchCount() !== 2 || root.argvError(1, "/usr/bin/pw-play", "tick.wav")) {
                    root.note(1, "FAIL sound throttle gap " + Tape.launchCount())
                    return
                }
                root.heard.settings.muted = true
                root.signalsBefore = Tape.signalCount()
                root.resumeAt = Date.now() + 80
                root.phase = 3
                return
            }
            if (root.phase === 3) {
                if (Tape.signalCount() <= root.signalsBefore) {
                    root.note(1, "FAIL sound mute kill " + Tape.signalCount())
                    return
                }
                var again = root.makePlayer()
                if (!again) {
                    root.note(1, "FAIL sound second player")
                    return
                }
                root.heard.settings.muted = false
                Tape.resetLog()
                again.play("cup")
                if (Tape.launchCount() !== 1) {
                    root.note(1, "FAIL sound destroy setup")
                    return
                }
                root.signalsBefore = Tape.signalCount()
                again.destroy()
                root.resumeAt = Date.now() + 80
                root.phase = 4
                return
            }
            if (root.phase === 4) {
                if (Tape.signalCount() <= root.signalsBefore) {
                    root.note(1, "FAIL sound destroy kill " + Tape.signalCount())
                    return
                }
                Tape.setPresent("/usr/bin/pw-play", false)
                Tape.setPresent("/usr/bin/paplay", true)
                var pap = root.makePlayer()
                if (!pap || pap.playerBin !== "/usr/bin/paplay") {
                    root.note(1, "FAIL sound paplay " + (pap ? pap.playerBin : "none"))
                    return
                }
                Tape.resetLog()
                root.heard.settings.muted = false
                pap.play("splash")
                if (root.argvError(0, "/usr/bin/paplay", "splash.wav")) {
                    root.note(1, "FAIL sound paplay argv")
                    return
                }
                pap.play("honk.wav")
                pap.play("../sounds/honk.wav")
                pap.play("nope")
                if (Tape.launchCount() !== 1) {
                    root.note(1, "FAIL sound honk reject " + Tape.launchCount())
                    return
                }
                pap.play("honk")
                if (Tape.launchCount() !== 2 || root.argvError(1, "/usr/bin/paplay", "honk.wav")) {
                    root.note(1, "FAIL sound honk " + Tape.launchCount())
                    return
                }
                pap.silence()
                Tape.setPresent("/usr/bin/pw-play", false)
                Tape.setPresent("/usr/bin/paplay", false)
                var none = root.makePlayer()
                if (!none || none.ready || none.playerBin !== "") {
                    root.note(1, "FAIL sound neither " + (none ? none.playerBin : "none"))
                    return
                }
                Tape.resetLog()
                none.play("putt")
                if (Tape.launchCount() !== 0) {
                    root.note(1, "FAIL sound neither launched")
                    return
                }
                var viewComp = Qt.createComponent(root.arg(2))
                if (viewComp.status !== Component.Ready) {
                    root.note(1, "FAIL sound view " + viewComp.errorString())
                    return
                }
                root.view = viewComp.createObject(root, { "width": 400, "height": 300 })
                var line = root.findName(root.view, "hudLine", 0)
                if (!line || line.text.indexOf(root.missing) < 0) {
                    root.note(1, "FAIL sound note " + (line ? line.text : "missing"))
                    return
                }
                root.view.soundAvailable = true
                if (line.text.indexOf(root.missing) >= 0) {
                    root.note(1, "FAIL sound note stayed " + line.text)
                    return
                }
                Tape.clearHook()
                var svcComp = Qt.createComponent(root.arg(1))
                if (svcComp.status !== Component.Ready) {
                    root.note(1, "FAIL sound service " + svcComp.errorString())
                    return
                }
                root.service = svcComp.createObject(root)
                root.phase = 5
                return
            }
            if (root.phase === 5) {
                var svc = root.service
                if (!svc) {
                    root.note(1, "FAIL sound no service")
                    return
                }
                if (!svc.soundGaveUp && ticks < 40)
                    return
                if (svc.soundAvailable || svc.soundNote !== root.missing) {
                    root.note(1, "FAIL sound service note " + svc.soundAvailable + " " + svc.soundNote)
                    return
                }
                root.bothPresent()
                var liveComp = Qt.createComponent(root.arg(1))
                var live = liveComp.createObject(root)
                if (!live || !live.soundAvailable) {
                    root.note(1, "FAIL sound service fallback " + (live ? live.soundAvailable : "none"))
                    return
                }
                if (live.soundNote) {
                    root.note(1, "FAIL sound service note on " + live.soundNote)
                    return
                }
                Tape.resetLog()
                live.showSurface("window")
                live.world.sfx.push("putt")
                root.service = live
                root.resumeAt = Date.now() + 80
                root.phase = 6
                return
            }
            if (root.phase === 6) {
                if (Tape.launchCount() !== 0) {
                    root.note(1, "FAIL sound service muted " + Tape.launchCount())
                    return
                }
                root.service.world.settings.muted = false
                root.service.world.sfx.push("putt")
                root.resumeAt = Date.now() + 80
                root.phase = 7
                return
            }
            if (root.phase === 7) {
                var err = root.argvError(0, "/usr/bin/pw-play", "putt.wav")
                if (err || Tape.launchCount() < 1) {
                    root.note(1, "FAIL sound service play " + err + " n " + Tape.launchCount())
                    return
                }
                root.signalsBefore = Tape.signalCount()
                root.service.close()
                if (Tape.signalCount() <= root.signalsBefore) {
                    root.note(1, "FAIL sound close kill " + Tape.signalCount())
                    return
                }
                root.note(0, "PASS sound")
            }
        }
    }
}
