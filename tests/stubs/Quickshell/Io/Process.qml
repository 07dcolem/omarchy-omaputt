import QtQuick

// Test double. It never starts python. A running=true assignment finishes
// on the next turn with exit code 0 and no output.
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

    function signal(sig) {}
    function write(text) {}

    onRunningChanged: {
        if (!running)
            return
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
