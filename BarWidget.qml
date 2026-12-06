import QtQuick
import qs.Commons as Commons
import qs.Ui

// One bar chip. The first bar to load owns the popout. Other monitors keep
// the icon and can still ask the shared service to open a window.
BarWidget {
  id: root
  moduleName: "io.github.07dcolem.omaputt"

  property var service: null
  property bool menuOpen: false
  property int lookupTicks: 0

  readonly property color ink: bar && bar.barForeground ? bar.barForeground : Commons.Color.foreground
  readonly property var popupBorder: Commons.Border.surfaceSpec("popups", "border", Commons.Color.popups.border, Math.max(1, Commons.Style.space(2)))
  readonly property int cardLeft: Math.round(Commons.Border.left(popupBorder) + gamePanel.padding)
  readonly property int cardRight: Math.round(Commons.Border.right(popupBorder) + gamePanel.padding)
  readonly property int cardTop: Math.round(Commons.Border.top(popupBorder) + gamePanel.padding)
  readonly property int cardBottom: Math.round(Commons.Border.bottom(popupBorder) + gamePanel.padding)

  // Slot size follows the bar. vertical / barSize / fixedEdge are the shell's.
  implicitWidth: root.vertical ? root.barSize : button.implicitWidth
  implicitHeight: root.vertical ? button.implicitWidth : root.barSize
  readonly property bool growFromStart: root.fixedEdge === "start"

  function tone(key, fallback) {
    var pal = service && service.colors ? service.colors : null
    var value = pal ? pal[key] : ""
    if (typeof value === "string" && value.length > 0) return value
    return fallback
  }

  function refresh() {
    var facade = bar && bar.shell
    var found = facade && facade.serviceFor ? facade.serviceFor(moduleName) : null
    if (found !== service) service = found
    if (service) service.claimPanel(root)
  }

  function togglePanel() {
    if (!service) return
    menuOpen = false
    if (service.surface === "panel") service.close()
    else service.showSurface("panel")
  }

  function toggleMenu() {
    if (!service) return
    if (service.surface === "panel") service.close()
    menuOpen = !menuOpen
  }

  onBarChanged: refresh()
  Component.onCompleted: refresh()
  Component.onDestruction: if (service && service.releasePanel) service.releasePanel(root)

  Timer {
    interval: 400
    repeat: true
    running: root.service === null && root.lookupTicks < 20
    onTriggered: {
      root.lookupTicks++
      root.refresh()
    }
  }

  QtObject {
    id: panelHost
    function close() {
      if (root.service && root.service.surface === "panel")
        root.service.close()
    }
  }

  QtObject {
    id: menuHost
    function close() { root.menuOpen = false }
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    slotSize: root.vertical ? root.barSize : Commons.Style.bar.iconSlot
    foreground: root.ink
    iconComponent: Component { Item {} }
    active: root.service && root.service.surface === "panel" && root.service.panelOwner === root
    tooltipText: "OmaPutt"
    onPressed: function(mouseButton) {
      root.refresh()
      if (mouseButton === Qt.RightButton) root.toggleMenu()
      else if (mouseButton === Qt.LeftButton) root.togglePanel()
    }

    LogoGlyph {
      anchors.centerIn: parent
      width: 15
      height: 15
      ink: button.active && button.useActiveColor ? button.activeColor : button.foreground
    }
  }

  KeyboardPanel {
    id: gamePanel
    anchorItem: button
    owner: panelHost
    bar: root.bar
    open: root.service && root.service.surface === "panel" && root.service.panelOwner === root
    focusTarget: gameView
    onOpenChanged: if (open && gameView) gameView.armFocus(false)
    contentWidth: gameView.panelNeedWidth
    contentHeight: gameView.panelNeedHeight

    Item {
      anchors.fill: parent
      LogoGlyph {
        x: 8
        y: 4
        width: 22
        height: 22
        accent: true
        colors: root.service ? root.service.colors : null
        ink: root.ink
      }
      GameView {
        id: gameView
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.topMargin: panelLogo
        anchors.bottom: parent.bottom
        frameLeft: root.cardLeft
        frameRight: root.cardRight
        frameTop: root.cardTop
        frameBottom: root.cardBottom
        fitScreenW: gamePanel.screenW > 0 ? gamePanel.screenW : 1920
        fitScreenH: gamePanel.screenH > 0 ? gamePanel.screenH : 1080
        fitCapW: gamePanel.availableCardWidth
        fitCapH: gamePanel.availableCardHeight
        world: root.service ? root.service.world : null
        api: root.service ? root.service.api : null
        colors: root.service ? root.service.colors : null
        soundAvailable: root.service ? root.service.soundAvailable : false
        fontFamily: root.service ? root.service.fontFamily : Commons.Style.fontFamily
        allowEditor: false
        hostName: "panel"
        reduceMotion: root.service ? root.service.reduceMotion : false
        active: gamePanel.open
        inboxNames: root.service ? root.service.inboxNames : []
        onCloseRequested: panelHost.close()
        onSurfaceRequested: function(name) { if (root.service) root.service.showSurface(name) }
        onExportRequested: if (root.service) root.service.exportCourse()
        onCopyRequested: function(id) { if (root.service) root.service.copyCourse(id) }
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

  KeyboardPanel {
    id: menuPanel
    anchorItem: button
    owner: menuHost
    bar: root.bar
    open: root.menuOpen
    focusTarget: windowChoice
    contentWidth: 220
    contentHeight: 108

    Column {
      width: parent.width
      spacing: 4
      FocusButton {
        id: windowChoice
        width: parent.width
        label: "Window"
        fill: root.tone("panel", "black")
        ink: root.tone("text", "white")
        edge: root.tone("panelEdge", "white")
        ring: root.tone("focus", "white")
        fontFamily: root.service ? root.service.fontFamily : Commons.Style.fontFamily
        KeyNavigation.down: fullChoice
        onActivated: {
          root.menuOpen = false
          if (root.service) root.service.showSurface("window")
        }
      }
      FocusButton {
        id: fullChoice
        width: parent.width
        label: "Full screen"
        fill: root.tone("panel", "black")
        ink: root.tone("text", "white")
        edge: root.tone("panelEdge", "white")
        ring: root.tone("focus", "white")
        fontFamily: root.service ? root.service.fontFamily : Commons.Style.fontFamily
        KeyNavigation.up: windowChoice
        onActivated: {
          root.menuOpen = false
          if (root.service) root.service.showSurface("fullscreen")
        }
      }
    }
  }
}
