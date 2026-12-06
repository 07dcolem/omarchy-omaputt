import QtQuick

// Focusable button. The ring color is the palette focus color, which is
// guarded to at least 3:1 against the panel behind it.
Rectangle {
  id: root

  property string label: ""
  property color ink: "white"
  property color fill: "black"
  property color ring: "white"
  property string fontFamily: "sans-serif"
  property int fontPixelSize: 13
  property bool lit: false

  signal activated()

  objectName: "focus"
  implicitWidth: Math.max(44, labelText.implicitWidth + 18)
  implicitHeight: Math.max(32, labelText.implicitHeight + 12)
  radius: 4
  color: root.fill
  border.width: (root.activeFocus || root.lit) ? 2 : 1
  border.color: (root.activeFocus || root.lit) ? root.ring : root.ink
  activeFocusOnTab: true

  Text {
    id: labelText
    anchors.left: parent.left
    anchors.right: parent.right
    anchors.leftMargin: 8
    anchors.rightMargin: 8
    anchors.verticalCenter: parent.verticalCenter
    horizontalAlignment: Text.AlignHCenter
    text: root.label
    color: root.ink
    font.family: root.fontFamily
    font.pixelSize: root.fontPixelSize
    textFormat: Text.PlainText
    elide: Text.ElideRight
  }

  MouseArea {
    anchors.fill: parent
    onClicked: root.activated()
  }

  Keys.onPressed: function(event) {
    if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space) {
      root.activated()
      event.accepted = true
      return
    }
    event.accepted = false
  }
}
