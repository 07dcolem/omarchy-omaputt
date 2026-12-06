# <img src="assets/logo.svg" width="40" height="40" align="top" alt=""> OmaPutt

[![Built for Omarchy: Plugin](https://raw.githubusercontent.com/tcballard/omarchy-badges/75975e5b5bf75e7ede3764bcd2950046f7abfe2c/badges/v1/omarchy-plugin.svg)](https://github.com/tcballard/omarchy-badges) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

OmaPutt is theme-colored mini-golf for the Omarchy bar, a resizable window, and full screen. One shared round stays put when you change surface, and every color comes from the active theme.

![OmaPutt in a window, colored by the current theme](assets/screenshot.png)

- Three built-in courses, plus custom courses you edit or import.
- Drag back from the ball to putt, or play a whole round from the keyboard.
- The bar panel matches the hole, so a tall green does not leave empty sides.
- The window and full screen include the tile editor, and a play zoom that follows the pointer. Zoomed play also shows the slope and the wind more clearly. The panel plays and picks courses, and does not zoom.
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

Turn off **Add to app launcher** in Settings first. The plugin is removed without running any code, so a launcher file that is still switched on is not deleted by `omarchy plugin remove`. If you cannot open Settings, run this before the remove:

```
python3 -I -S ~/.config/omarchy/plugins/io.github.07dcolem.omaputt/helpers/state.py launcher-remove
```

While the Omarchy shell is running, this does the same removal:

```
omarchy-shell io.github.07dcolem.omaputt removeLauncher
```

That deletes `~/.local/share/applications/omaputt.desktop` only when it is a regular file with an `X-OmaPutt-Managed=true` line, and deletes an icon only when its path and checksum match the record in the state directory. Anything else is left in place, including a desktop file or icon you created yourself.

Removal also leaves `~/.local/state/omarchy/omaputt/` on disk (scores, settings, custom courses, exports, and anything you dropped in `inbox/`). Delete that directory yourself if you want it gone. If Add to app launcher is still on, the next time the shell starts OmaPutt it writes the launcher file again.

## Compatibility

Omarchy 4.6.0

Sound prefers QtMultimedia (`qt6-multimedia`). Stock Omarchy 4.6 does not include that package. OmaPutt then plays the bundled sounds with `/usr/bin/pw-play`, or with `/usr/bin/paplay` when `pw-play` is missing. If none of those is available, the game stays silent and the HUD says sound is unavailable. Sound starts muted, and mute is remembered.

Last tested: Omarchy 4.6.0.r8857 (stock install) in a cua sandbox on 2026-12-06, tokyo-night and catppuccin-latte. Sound was not tested because stock Omarchy has no qt6-multimedia.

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
| Zoom button, then move the pointer | Play zoom in the window and full screen. The wheel changes the level. Slope lines, downhill marks, and the wind are easier to see. |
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
| T | Terrain view. Arrow keys pan. `+` / `-` zoom the terrain. |
| Z | Zoom the playfield in the window and full screen. The panel ignores Z. Zoom shows slope lines, downhill marks, drifting wind, and a larger wind arrow at the edge of the view. |
| `+` / `-` or the wheel | When play zoom is on, change it from 1.5× to 3×. In terrain view, zoom the terrain. |
| M | Mute or unmute. The HUD shows Muted while sound is off. |
| P | Pause menu. |
| Esc | Leave zoom first, then close the top overlay, then the surface. In practice, the last Esc leaves practice. |
| ? or F1 | Key help for the current screen. |
| F | Cycle panel, window, full screen. |
| Ctrl+1 / Ctrl+2 / Ctrl+3 | Open the panel, the window, or full screen. |

### Keyboard, menus

Tab and Shift+Tab move focus. Arrow keys move within a list. Enter or Space activates the focused control. The focus ring uses the theme palette and stays at least 3:1 against its background.

The course picker, pause menu, scorecard, settings, import list, records, and help list all scroll. Arrow keys keep the focused row on the card. The course list keeps New course, Edit a copy, and Settings pinned under the scrolling courses. Practice, Records, and Copy course follow the courses on that list. Copy course is in the window and full screen. Those menus and cards pop open and closed with the same window motion as the desktop. The aim mark is visible before you charge. Slope shows as light and dark in the normal view, and as stronger shading plus contour lines in the terrain view. Zoomed play uses a lighter version of that slope drawing, plus small downhill marks, streaks that drift with the wind, and a wind arrow at the edge of the view. The hole-done card shows strokes, par, and the score word.

The scorecard lists each hole's strokes, par, and plus or minus, then the round against the course par. A new best is marked on the total and on any hole that just beat its best. Records lists every course's best total, with the difference from par when it is known, and each hole's best. Practice, from the course list, plays one hole over again. The HUD says Practice. R retries that hole. Esc, or Leave practice, returns to the course list without a scorecard. Practice stays clear and does not change bests. A hole in one, an eagle or better, and a new best round show a short banner. Confetti and a sound play with it. Reduced motion keeps the banner only. Mute keeps the banner and skips the sound. Practice can celebrate a hole, and it does not claim a personal best.

Moving to the next hole plays one short transition, about half a second: a pop, a sideways scroll, a split into tiles, a retile, or a workspace slide. The panel, the window, and full screen all use it. The field still meets the panel edges when the motion ends, including when the next hole is a different shape. Play zoom stays at the level you set and comes back when the new hole is ready. **Animations** in Settings is on until you turn it off. Reduced motion, or Animations off, changes the hole and the menus immediately.

Starting a course, the next course, or a practice hole shows the course name and a line such as "9 holes, par 27" (or "1 hole" when the course has one). That title runs for about two seconds, then fades into the hole. One of seven effects is chosen for the round: Decrypt, Beams, Rain, Burn, Swarm, Slide, or Matrix. The same effect does not play twice in a row. Any key or a click skips the title, and that key does not also putt, aim, or open a menu. **Animations** covers this intro. Reduced motion, or Animations off, shows the hole at once.

Most holes are clear. Some roll rain, a storm, gusty wind, or fog for that hole in the round. Rain shortens the roll a little. A storm does that and moves the wind while you play. Gusty wind is stronger and moves the same way. Fog hides the far part of the aim line. The HUD names the condition next to the wind, and says nothing extra on a clear hole. Rarely, something stranger shows up, and it is easy to spot. **Weather** in Settings is on until you turn it off. Off plays every hole in the clear. When Omarchy has animations turned off, the moving rain, wind streaks, and flashes stop, a few of those strangers stay where they landed, and the label and the fog veil stay.

### Settings

Settings is in the course list. Shake, mute, weather, and animations apply to the round. **Weather** is on until you turn it off. **Animations** is on until you turn it off. Off, like reduced motion, skips hole transitions, menu pops, and the course intro. **Add to app launcher** is off until you turn it on. Turning it on writes one file, `~/.local/share/applications/omaputt.desktop`, and installs the plugin logo under `~/.local/share/icons/hicolor/` when that icon name is free. Turning it off removes that desktop file only if it is still the one OmaPutt wrote, removes the icon only if the saved checksum still matches, and drops the icon records. When the hicolor icon index is present, the icon cache is refreshed. That refresh never blocks the toggle.

The launcher works only while the Omarchy shell is running. `omarchy-shell` forwards the open request to the shell. It does not start the shell. If `omaputt.png` is already someone else's file, the icon is installed as `omaputt-plugin` instead. If that name is taken too, the launcher entry uses a generic icon and the other files are left alone.

### Keyboard, editor

The editor is in the window and in full screen. The panel can open a course but cannot edit it.

| Key | Action |
| --- | --- |
| Arrow keys or WASD | Move the tile cursor. Shift moves four tiles. |
| `[` / `]` | Cycle the tile tool. |
| Tab / Shift+Tab | Move through the name fields, the tools, and the toolbar. |
| Return | Commit a name and move to the next field. On Save, write the course. |
| Esc | Leave a text field and return to the map. With no field focused, close the surface. |
| Space or Enter | Paint the cursor tile. |
| `+` / `-` or Page Up / Page Down | Raise or lower the cursor tile. |
| Tee and Cup tools, then Space | Set the tee or the cup at the cursor. |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo. |
| Toolbar buttons | Add, duplicate, or delete a hole. Resize. Step par. Playtest. Save, import, export. Save writes the status line "Saved". |

Names are typed on a plain key line. Paste is ignored. `/`, tab, and line breaks are rejected. Course names stop at 32 characters, hole names at 42, author names at 32.

## Courses

| Course | Holes | Feel |
| --- | --- | --- |
| Hyprlinks | 9 | The original nine layouts: open greens, a dogleg, a causeway, a mill on the last hole. |
| The Tiling Links | 9 | Rectangular panes, gaps, and rails. Moderate. |
| Dotfile Dunes | 9 | Sand, dune ridges, and wind that pushes from tee toward cup. Harder. |

Built-in courses are read-only. "Edit a copy" (window or full screen) saves a separate course. A new course stays in the editor until you press Save. Import does not write that unsaved course. If the editor has unsaved work, import asks first and then adds only the imported course. Custom courses are capped at 100, each at most 240000 bytes.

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
| Numbers | Finite. Par must be a whole number from 1 to 8. Heights must be from -1.5 to 8, or a digit 0–8 in a height string. Out of range is rejected, not clamped. |
| Names | Course 32, hole 42, author 32. `/`, tab, CR, and LF are rejected. |
| Other keys | Dropped. `__proto__`, `constructor`, and `prototype` are ignored. |

The tee and the cup must sit on a playable tile (green, fairway, rough, or sand). Error text is a short fixed sentence and does not repeat the file. Saved courses are written back from the parsed object. File names are generated ids of 12 letters or digits, never taken from the course name.

Export copies that JSON to the clipboard, or writes it under `~/.local/state/omarchy/omaputt/export/`. Copy course copies the same JSON to the clipboard and does not write a file. It is on the course list and in the editor, in the window and full screen. If the clipboard tool is missing, the copy times out, or the course is too large, the status line says so and nothing is written.

## Files

| Path | What it is |
| --- | --- |
| `~/.local/state/omarchy/omaputt/settings.json` | Mute, screen shake, weather, animations, Add to app launcher, last course. Schema version 1. Starts muted, launcher off, weather and animations on. A missing animations key stays on. |
| `~/.local/state/omarchy/omaputt/scores.json` | Best total per course and best per hole. Schema version 2. A version 1 file still loads and is saved as version 2. Practice rounds are not stored. |
| `~/.local/state/omarchy/omaputt/courses/` | Custom courses, one file per generated id. |
| `~/.local/state/omarchy/omaputt/index.json` | Checksums for courses this plugin wrote. A file without a matching checksum is left in place. |
| `~/.local/state/omarchy/omaputt/export/` | Courses you exported. |
| `~/.local/state/omarchy/omaputt/inbox/` | Your drop folder. Read only. |
| `~/.local/state/omarchy/omaputt/launcher.json` | Paths and SHA-256 checksums of icon files this plugin installed. Removal deletes an icon only when both still match, then drops this record. |
| `~/.local/share/applications/omaputt.desktop` | App launcher entry. Written only while Add to app launcher is on, and only if that file is missing or already marked `X-OmaPutt-Managed=true`. |
| `~/.local/share/icons/hicolor/256x256/apps/omaputt.png` | Plugin logo, or `omaputt-plugin.png` when `omaputt.png` is already in use. |
| `~/.local/share/icons/hicolor/scalable/apps/omaputt.svg` | Same icon as an SVG, under the same name. |

The state directory is created mode 0700. A corrupt or oversized save is ignored and left on disk. Nothing is deleted unless you delete a custom course in the game, and then only when the checksum still matches, or you turn off Add to app launcher, which removes only the marked launcher file and recorded icons.

There is no hotkey written into Hyprland. Bind a key yourself if you want one, for example to `omarchy-shell io.github.07dcolem.omaputt open-panel`.

## License

[MIT](LICENSE). Copyright (c) 2026 Dylan Coleman.
