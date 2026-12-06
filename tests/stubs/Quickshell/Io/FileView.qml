import QtQuick

QtObject {
    property string path: ""
    property bool printErrors: false
    property bool blockAllReads: false
    property bool preload: false
    property bool watchChanges: false

    function text() { return "" }
}
