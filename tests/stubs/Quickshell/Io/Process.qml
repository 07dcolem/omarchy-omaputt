import QtQuick
import "tape.js" as Tape

// Test double. It never starts python. A running=true assignment finishes
// on the next turn with exit code 0 and no output. pw-play and paplay stay
// running until signal(), so the sound tests can see the cap and the kill.
QtObject {
    id: root

    property bool clearEnvironment: false
    property var environment: ({})
    property bool stdinEnabled: false
    property var command: []
    property bool running: false
    readonly property int processId: 0
    property var stdout: null
    property var stderr: null

    signal started()
    signal exited(int code)

    function playerBin() {
        var parts = command || []
        return parts.length ? String(parts[0]) : ""
    }

    function isPlayer() {
        var bin = playerBin()
        return bin === "/usr/bin/pw-play" || bin === "/usr/bin/paplay"
    }

    function signal(sig) {
        if (!isPlayer())
            return
        Tape.noteSignal()
        if (running) {
            running = false
            exited(0)
        }
    }
    function write(text) {}

    onRunningChanged: {
        if (!running)
            return
        if (isPlayer()) {
            Tape.noteLaunch(command || [])
            return
        }
        console.log("omaputt-stub-process")
        var cmd = ""
        var parts = command || []
        for (var i = 0; i < parts.length; i++) cmd += parts[i] + " "
        var payload = ""
        if (cmd.indexOf("read-theme") >= 0)
            payload = "{\"blue\":\"#7aa2f7\",\"green\":\"#9ece6a\"}"
        Qt.callLater(function () {
            if (!root.running)
                return
            if (payload && stdout && stdout.read)
                stdout.read(payload)
            root.running = false
            root.exited(0)
        })
    }
}
