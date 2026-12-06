import QtQuick

// Focusable button. The ring sits outside the face, in the palette focus
// color, which is guarded to at least 3:1 against the panel and the page.
Rectangle {
  id: root

  property string label: ""
  property color ink: "white"
  property color fill: "black"
  property color edge: "transparent"
  property color ring: "white"
  property string fontFamily: "sans-serif"
  property int fontPixelSize: 14
  property bool lit: false
  // While putting, Space and the aim keys belong to the course. Enter still
  // activates the focused control.
  property bool passPlay: false

  signal activated()
  signal moveRequested(int dir)

  property string menuId: ""
  property int menuPos: -1
  property bool arrowsMove: false
  // A closing card keeps its rows on screen for the pop, but they are not controls.
  property bool menuGhost: false

  objectName: "focus"
  activeFocusOnTab: !menuGhost
  implicitWidth: Math.max(64, labelText.implicitWidth + 28)
  implicitHeight: Math.max(40, labelText.implicitHeight + 20)
  radius: 8
  color: "transparent"

  Rectangle {
    id: face
    anchors.fill: parent
    anchors.margins: 4
    radius: 6
    color: root.fill
    border.width: root.lit ? 2 : 1
    border.color: root.lit ? root.ring : root.edge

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
  }

  Rectangle {
    visible: root.activeFocus
    anchors.fill: parent
    radius: 8
    color: "transparent"
    border.width: 3
    border.color: root.ring
  }

  MouseArea {
    anchors.fill: parent
    onClicked: if (!root.menuGhost) root.activated()
  }

  function onKey(event) {
    if (!event) return
    if (root.menuGhost) {
      event.accepted = false
      return
    }
    var aimKey = event.key === Qt.Key_Space || event.key === Qt.Key_Left || event.key === Qt.Key_Right
                 || event.key === Qt.Key_Up || event.key === Qt.Key_Down
                 || event.key === Qt.Key_A || event.key === Qt.Key_D
                 || event.key === Qt.Key_W || event.key === Qt.Key_S
    if (root.passPlay && aimKey) {
      event.accepted = false
      return
    }
    if (root.arrowsMove && (event.key === Qt.Key_Up || event.key === Qt.Key_Down
        || event.key === Qt.Key_W || event.key === Qt.Key_S)) {
      root.moveRequested(event.key === Qt.Key_Up || event.key === Qt.Key_W ? -1 : 1)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space) {
      root.activated()
      event.accepted = true
      return
    }
    event.accepted = false
  }

  Keys.onPressed: function(event) { root.onKey(event) }
}
