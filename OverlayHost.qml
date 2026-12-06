import QtQuick
import Quickshell
import Quickshell.Wayland

// Full-screen layer-shell host. The service stays loaded; this window is
// visible only while that one session asks for full screen.
Item {
  id: root

  property var service: null
  property var shell: null
  property var manifest: null

  function claim() {
    if (service && service.claimOverlay) service.claimOverlay(root)
  }

  onServiceChanged: claim()
  Component.onCompleted: claim()
  Component.onDestruction: if (service && service.releaseOverlay) service.releaseOverlay(root)

  PanelWindow {
    id: stage
    visible: root.service && root.service.surface === "fullscreen" && root.service.overlayOwner === root
    anchors.top: true
    anchors.bottom: true
    anchors.left: true
    anchors.right: true
    color: "transparent"
    WlrLayershell.namespace: "omaputt"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.Exclusive
    exclusionMode: ExclusionMode.Ignore

    GameView {
      id: game
      anchors.fill: parent
      world: root.service ? root.service.world : null
      api: root.service ? root.service.api : null
      colors: root.service ? root.service.colors : null
      soundAvailable: root.service ? root.service.soundAvailable : false
      fontFamily: root.service ? root.service.fontFamily : "sans-serif"
      allowEditor: true
      hostName: "fullscreen"
      active: stage.visible
      inboxNames: root.service ? root.service.inboxNames : []
      onCloseRequested: if (root.service) root.service.close()
      onSurfaceRequested: function(name) { if (root.service) root.service.showSurface(name) }
      onExportRequested: if (root.service) root.service.exportCourse()
      onClipboardRequested: if (root.service) root.service.importClipboard()
      onInboxRequested: function(name) { if (root.service) root.service.readInbox(name) }
      onInboxRefresh: if (root.service) root.service.refreshInbox()
      onLauncherRequested: function(op) {
        if (!root.service) return
        if (op === "on") root.service.enqueue({ op: "launcher-on", kind: "launcher" })
        else if (op === "off") root.service.enqueue({ op: "launcher-off", kind: "launcher" })
      }
    }
  }
}
