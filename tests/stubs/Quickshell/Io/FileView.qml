import QtQuick
import "tape.js" as Tape

QtObject {
    property string path: ""
    property bool printErrors: false
    property bool blockAllReads: false
    property bool preload: false
    property bool watchChanges: false

    function text() {
        var hooked = Tape.textFor(path)
        if (hooked === null || hooked === undefined)
            return ""
        return String(hooked)
    }
}
