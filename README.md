# <img src="assets/logo.svg" width="40" height="40" align="top" alt=""> OmaPutt

[![Built for Omarchy: Plugin](https://raw.githubusercontent.com/tcballard/omarchy-badges/75975e5b5bf75e7ede3764bcd2950046f7abfe2c/badges/v1/omarchy-plugin.svg)](https://github.com/tcballard/omarchy-badges) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

OmaPutt is theme-colored mini-golf for the Omarchy bar, a resizable window, and full screen. One shared round stays put when you change surface, and every color comes from the active theme.

![OmaPutt in a window, colored by the current theme](assets/screenshot.png)

- Three built-in courses, plus custom courses you edit or import.
- Drag back from the ball to putt, or play a whole round from the keyboard.
- The window and full screen include the tile editor. The panel plays and picks courses.
- Sounds are synthesized in the repo and start muted.
- Best scores and courses stay in `~/.local/state/omarchy/omaputt/`.

## Install

```
omarchy plugin add https://github.com/07dcolem/omarchy-omaputt.git --enable
```

The bar icon is a flag and a cup. Left click opens the panel. Right click offers Window and Full screen.

## Remove

```
omarchy plugin remove io.github.07dcolem.omaputt
```

Removal leaves `~/.local/state/omarchy/omaputt/` on disk (scores, settings, custom courses, exports, and anything you dropped in `inbox/`). Delete that directory yourself if you want it gone.

## Compatibility

Omarchy 4.6.0

Sound needs the `qt6-multimedia` package, which a stock Omarchy 4.6 install does not include. Without it the game runs silent.

Last tested: (filled in after sandbox test)

## Usage

Only one surface is visible at a time. Opening another one keeps the same hole, strokes, and aim. From a shell:

```
omarchy-shell io.github.07dcolem.omaputt open-panel
omarchy-shell io.github.07dcolem.omaputt open-window
omarchy-shell io.github.07dcolem.omaputt open-fullscreen
omarchy-shell io.github.07dcolem.omaputt close
```

### Mouse

| Action | Where |
| --- | --- |
| Drag back from the ball, release to putt | Play |
| Click a button | Menus, HUD, editor |
| Drag to pan, wheel to zoom | Terrain view |
| Paint with the current tool | Editor |

### Keyboard, play

| Key | Action |
| --- | --- |
| Left / Right or A / D | Rotate aim. Hold Shift for a fine step. |
| Up / Down or W / S | Nudge power. |
| Hold Space | Charge power. Releasing Space keeps the power. |
| Enter | Putt. On the hole-done card, go to the next hole. |
| R | Retry the hole. |
| N | Next hole, from the hole-done card. |
| T | Terrain view. Arrow keys pan. `+` / `-` zoom. |
| M | Mute or unmute. |
| P or Esc | Pause menu. Esc closes the top overlay first, then the surface. |
| ? or F1 | Key help for the current screen. |
| F | Cycle panel, window, full screen. |
| Ctrl+1 / Ctrl+2 / Ctrl+3 | Open the panel, the window, or full screen. |

### Keyboard, menus

Tab and Shift+Tab move focus. Arrow keys move within a list. Enter or Space activates the focused control. The focus ring uses the theme palette and stays at least 3:1 against its background.

The course picker, pause menu, scorecard, settings, import list, and editor toolbar all work this way.

### Keyboard, editor

The editor is in the window and in full screen. The panel can open a course but cannot edit it.

| Key | Action |
| --- | --- |
| Arrow keys or WASD | Move the tile cursor. Shift moves four tiles. |
| `[` / `]` | Cycle the tile tool. Tab still moves among the toolbar buttons. |
| Space or Enter | Paint the cursor tile. |
| `+` / `-` or Page Up / Page Down | Raise or lower the cursor tile. |
| Tee and Cup tools, then Space | Set the tee or the cup at the cursor. |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo. |
| Toolbar buttons | Add, duplicate, or delete a hole. Resize. Step par. Playtest. Save, import, export. |

Names are typed on a plain key line. Paste is ignored. `/`, tab, and line breaks are rejected. Course names stop at 32 characters, hole names at 42, author names at 32.

## Courses

| Course | Holes | Feel |
| --- | --- | --- |
| Hyprlinks | 9 | The original nine layouts: open greens, a dogleg, a causeway, a mill on the last hole. |
| The Tiling Links | 9 | Rectangular panes, gaps, and rails. Moderate. |
| Dotfile Dunes | 9 | Sand, dune ridges, and wind that pushes from tee toward cup. Harder. |

Built-in courses are read-only. "Edit a copy" (window or full screen) saves a separate course. Custom courses are capped at 100, each at most 240000 bytes.

### Import format

Both import paths use the same checks. "Import from clipboard" reads the clipboard only when you activate it. The inbox is `~/.local/state/omarchy/omaputt/inbox/`: drop a `*.json` file there and pick it in the list. Inbox files are never modified or deleted.

A course is JSON, schema version 1:

```json
{
  "version": 1,
  "name": "Night Shift",
  "author": "Player",
  "holes": [
    {
      "name": "First",
      "par": 3,
      "map": ["......", ".T..C.", "......", "......"]
    }
  ]
}
```

| Limit | Value |
| --- | --- |
| File size | 240000 bytes. Larger input is rejected, not truncated. |
| Holes | 1 to 18 |
| Map | Rectangular, 4 to 24 columns, 4 to 32 rows |
| Tiles | `.` green, `F` fairway, `R` rough, `S` sand, `W` water, `#` wall, space void, `T` tee on green, `C` cup on green |
| Numbers | Finite. Par is clamped to 1–8. Heights are clamped to -1.5–8. |
| Names | Course 32, hole 42, author 32. `/`, tab, CR, and LF are rejected. |
| Other keys | Dropped. `__proto__`, `constructor`, and `prototype` are ignored. |

The tee and the cup must sit on a playable tile (green, fairway, rough, or sand). Error text is a short fixed sentence and does not repeat the file. Saved courses are written back from the parsed object. File names are generated ids of 12 letters or digits, never taken from the course name.

Export copies that JSON to the clipboard, or writes it under `~/.local/state/omarchy/omaputt/export/`.

## Files

| Path | What it is |
| --- | --- |
| `~/.local/state/omarchy/omaputt/settings.json` | Mute, screen shake, last course. Schema version 1. Starts muted. |
| `~/.local/state/omarchy/omaputt/scores.json` | Best total per course and best per hole. |
| `~/.local/state/omarchy/omaputt/courses/` | Custom courses, one file per generated id. |
| `~/.local/state/omarchy/omaputt/index.json` | Checksums for courses this plugin wrote. A file without a matching checksum is left in place. |
| `~/.local/state/omarchy/omaputt/export/` | Courses you exported. |
| `~/.local/state/omarchy/omaputt/inbox/` | Your drop folder. Read only. |

The directory is created mode 0700. A corrupt or oversized save is ignored and left on disk. Nothing is deleted unless you delete a custom course in the game, and then only when the checksum still matches.

There is no hotkey written into Hyprland. Bind a key yourself if you want one, for example to `omarchy-shell io.github.07dcolem.omaputt open-panel`.

## License

[MIT](LICENSE). Copyright (c) 2026 Dylan Coleman.
