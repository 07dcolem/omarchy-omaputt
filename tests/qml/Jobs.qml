import QtQuick
import QtQuick.Window

// Loads Service.qml against the stubbed shell modules. The helper queue must
// not throw, and a second surface must not steal a live claim.
Window {
    id: root
    width: 640
    height: 480
    visible: true
    color: "black"
    title: "OmaPutt jobs"

    property int exitCode: 1
    property string detail: "FAIL jobs not ready"
    property bool noted: false
    property int phase: 0
    property var service: null

    function note(code, text) {
        if (noted)
            return
        noted = true
        exitCode = code
        detail = text
        console.log(text)
        Qt.exit(code)
    }

    function servicePath() {
        var args = Qt.application.arguments
        for (var i = 0; i < args.length; i++) {
            if (args[i] === "--" && i + 1 < args.length)
                return args[i + 1]
        }
        return "../../Service.qml"
    }

    Item { id: barA }
    Item { id: barB }
    Item { id: overA }
    Item { id: overB }

    Timer {
        interval: 40
        repeat: true
        running: true
        property int ticks: 0
        onTriggered: {
            ticks++
            var svc = root.service
            if (!svc) {
                if (ticks > 40)
                    root.note(1, "FAIL jobs no service")
                return
            }
            if (root.phase === 0) {
                if (ticks < 25)
                    return
                if (svc.busy || !svc.bootDone) {
                    if (ticks > 80)
                        root.note(1, "FAIL jobs boot busy " + svc.busy + " done " + svc.bootDone + " kind " + svc.jobKind)
                    return
                }
                try {
                    var idle = svc.jobs()
                    if (!idle || idle.length !== 0) {
                        root.note(1, "FAIL jobs idle " + (idle ? idle.length : "null"))
                        return
                    }
                    svc.enqueue({ op: "read", arg: "settings", kind: "boot-settings" })
                    svc.enqueue({ op: "read", arg: "scores", kind: "boot-scores" })
                    var queued = svc.jobs()
                    if (!queued || queued.length !== 1) {
                        root.note(1, "FAIL jobs queued " + (queued ? queued.length : "null"))
                        return
                    }
                    if (svc.claimPanel(barA) !== true) {
                        root.note(1, "FAIL jobs claim panel")
                        return
                    }
                    if (svc.claimPanel(barB) !== false) {
                        root.note(1, "FAIL jobs second panel")
                        return
                    }
                    if (svc.claimPanel(barA) !== true) {
                        root.note(1, "FAIL jobs reclaim panel")
                        return
                    }
                    if (svc.claimOverlay(overA) !== true) {
                        root.note(1, "FAIL jobs claim overlay")
                        return
                    }
                    if (svc.claimOverlay(overB) !== false) {
                        root.note(1, "FAIL jobs second overlay")
                        return
                    }
                    if (svc.claimOverlay(overA) !== true) {
                        root.note(1, "FAIL jobs reclaim overlay")
                        return
                    }
                    svc.releasePanel(barA)
                    if (svc.claimPanel(barB) !== true) {
                        root.note(1, "FAIL jobs panel after release")
                        return
                    }
                    svc.releaseOverlay(overA)
                    if (svc.claimOverlay(overB) !== true) {
                        root.note(1, "FAIL jobs overlay after release")
                        return
                    }
                } catch (err) {
                    root.note(1, "FAIL jobs throw " + err)
                    return
                }
                root.phase = 1
                return
            }
            if (svc.busy) {
                if (ticks > 120)
                    root.note(1, "FAIL jobs still busy " + svc.jobKind)
                return
            }
            var left = 0
            try { left = svc.jobs().length } catch (err2) {
                root.note(1, "FAIL jobs() " + err2)
                return
            }
            if (left !== 0) {
                root.note(1, "FAIL jobs left " + left)
                return
            }
            root.note(0, "PASS jobs")
        }
    }

    Timer {
        interval: 8000
        running: true
        repeat: false
        onTriggered: root.note(1, "FAIL jobs timeout")
    }

    Component.onCompleted: {
        var comp = Qt.createComponent(root.servicePath())
        function adopt() {
            if (comp.status === Component.Loading)
                return
            if (comp.status !== Component.Ready) {
                root.note(1, "FAIL jobs load " + comp.errorString())
                return
            }
            var obj = comp.createObject(root)
            if (!obj) {
                root.note(1, "FAIL jobs create " + comp.errorString())
                return
            }
            root.service = obj
            try {
                var q = obj.jobs()
                if (!q)
                    root.note(1, "FAIL jobs() empty")
            } catch (err) {
                root.note(1, "FAIL jobs() " + err)
            }
        }
        if (comp.status === Component.Loading)
            comp.statusChanged.connect(adopt)
        else
            adopt()
    }
}
