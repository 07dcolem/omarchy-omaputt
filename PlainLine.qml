import QtQuick

// One text line driven by key events. It is not a native text control,
// and it never reads the clipboard. Paste is ignored.
FocusScope {
  id: root

  property string text: ""
  property string placeholderText: ""
  property int maximumLength: 32
  property color ink: "white"
  property color dim: "white"
  property color ring: "white"
  property color edge: "transparent"
  property color fill: "black"
  property string fontFamily: "sans-serif"
  property int fontPixelSize: 14

  signal accepted(string value)
  signal rejected()

  function stepFocus(forward) {
    var nxt = root.nextItemInFocusChain(!!forward)
    if (nxt && nxt !== root) nxt.forceActiveFocus()
  }

  function onKey(event) {
    if (!event) return
    if (!root.activeFocus) return
    event.accepted = false
    if (event.matches && (event.matches(StandardKey.Paste) || event.matches(StandardKey.Copy) || event.matches(StandardKey.Cut))) {
      event.accepted = true
      return
    }
    // Undo and surface keys belong to the game, not this line.
    var mods = event.modifiers || 0
    if ((mods & Qt.ControlModifier) || (mods & Qt.MetaModifier))
      return
    if (event.key === Qt.Key_Tab) {
      root.stepFocus(true)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Backtab) {
      root.stepFocus(false)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Up || event.key === Qt.Key_Down)
      return
    if (event.key === Qt.Key_Escape) {
      root.editing = false
      root.draft = root.text
      root.rejected()
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
      var next = root.draft.replace(/^\s+|\s+$/g, "")
      root.accepted(next)
      root.stepFocus(true)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Backspace) {
      if (root.cursor > 0) {
        root.draft = root.draft.slice(0, root.cursor - 1) + root.draft.slice(root.cursor)
        root.cursor -= 1
      }
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Delete) {
      root.draft = root.draft.slice(0, root.cursor) + root.draft.slice(root.cursor + 1)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Left) {
      root.cursor = Math.max(0, root.cursor - 1)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Right) {
      root.cursor = Math.min(root.draft.length, root.cursor + 1)
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_Home) {
      root.cursor = 0
      event.accepted = true
      return
    }
    if (event.key === Qt.Key_End) {
      root.cursor = root.draft.length
      event.accepted = true
      return
    }
    if (event.text && event.text.length === 1 && event.key !== Qt.Key_Tab && event.key !== Qt.Key_Backtab) {
      root.insert(event.text)
      event.accepted = true
    }
  }

  objectName: "line"

  property string draft: ""
  property int cursor: 0
  property bool editing: false
  property bool caretOn: true

  implicitWidth: 160
  implicitHeight: line.implicitHeight + 18
  activeFocusOnTab: true

  onActiveFocusChanged: {
    if (activeFocus) {
      draft = text
      cursor = draft.length
      editing = true
      caretOn = true
      blink.start()
    } else {
      blink.stop()
      editing = false
    }
  }

  function forbidden(ch) {
    if (!ch || ch.length !== 1) return true
    var code = ch.charCodeAt(0)
    if (code < 32 || code === 127) return true
    if (ch === "/" || ch === "\t" || ch === "\n" || ch === "\r") return true
    return false
  }

  function insert(ch) {
    if (forbidden(ch)) return
    if (draft.length >= maximumLength) return
    draft = draft.slice(0, cursor) + ch + draft.slice(cursor)
    cursor += 1
    caretOn = true
  }

  Rectangle {
    visible: root.activeFocus
    anchors.fill: parent
    radius: 8
    color: "transparent"
    border.width: 3
    border.color: root.ring
  }

  Rectangle {
    anchors.fill: parent
    anchors.margins: 4
    radius: 4
    color: root.fill
    border.width: 1
    border.color: root.edge.a > 0 ? root.edge : root.dim

    Text {
      id: line
      x: 6
      anchors.verticalCenter: parent.verticalCenter
      width: parent.width - 12
      text: {
        var shown = root.editing ? root.draft : root.text
        if (!shown && !root.editing) return root.placeholderText
        return shown
      }
      color: (!root.editing && !root.text) ? root.dim : root.ink
      font.family: root.fontFamily
      font.pixelSize: root.fontPixelSize
      textFormat: Text.PlainText
      elide: Text.ElideRight
    }

    Rectangle {
      visible: root.activeFocus && root.caretOn
      x: 6 + Math.min(line.implicitWidth, line.width)
      width: 1
      height: line.implicitHeight
      anchors.verticalCenter: parent.verticalCenter
      color: root.ink
    }
  }

  Timer {
    id: blink
    interval: 500
    repeat: true
    onTriggered: root.caretOn = !root.caretOn
  }

  Keys.onPressed: function(event) { root.onKey(event) }
}
