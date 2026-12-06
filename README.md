# <img src="assets/logo.svg" width="40" height="40" align="top" alt=""> OmaPutt

[![Built for Omarchy: Plugin](https://raw.githubusercontent.com/tcballard/omarchy-badges/75975e5b5bf75e7ede3764bcd2950046f7abfe2c/badges/v1/omarchy-plugin.svg)](https://github.com/tcballard/omarchy-badges) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

OmaPutt is theme-colored mini-golf for the Omarchy bar, a resizable window, and full screen. One shared round stays put when you change surface, and every color comes from the active theme.

![OmaPutt in a window with raining penguins, colored by the current theme](assets/screenshot.png)

- Three built-in courses: Hyprlinks, The Tiling Links, and Dotfile Dunes. Custom courses can be edited or imported. The editor and Copy course are in the window and full screen only. The panel plays and picks courses.
- Scorecards and personal bests are kept per course and per hole. Records shows them, and a new best is marked on the card. Practice never records.
- Practice picks any hole. Retry plays that hole again. Practice weather is always clear.
- Copy course, in the window and full screen, sends the course JSON to `/usr/bin/wl-copy`. Import from clipboard reads with `/usr/bin/wl-paste` only when you choose it, or from a file in the inbox. Input over 240000 bytes is rejected. If `wl-copy` is missing, the status line says so.
- About 1 hole in 14 gets rain, a storm, gusty wind, or fog. Rain multiplies rolling friction by 1.04. Storm gusts within ±10% of the seeded speed, capped at 14 mph. Gusty raises the base to min(14, speed × 1.05 + 0.5) and then uses the same gust. Fog hides the far aim line. Clear-day physics is unchanged. Weather in Settings is on by default.
- About 1 hole in 50, raining penguins fall on the green. They are visual only, and Weather off skips them.
- Starting a course shows the name and a line such as "9 holes, par 27", with one of seven text effects. Any key or a click skips it. Animations off, or reduced motion, skips it. Hole-to-hole transitions and menu pops follow the same setting.
- Sounds use QtMultimedia when that module is available. Otherwise OmaPutt plays them with `pw-play` or `paplay`. Sound starts muted. If none of those is available, the game stays silent. No extra packages are required to install. The state helper is `/usr/bin/python3`, which ships with Omarchy.
- The window and full screen zoom with Z or the Zoom button. The view follows the pointer, and the ball when the pointer is still. The panel does not zoom.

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

## Play

Drag back from the ball and release to putt. Tab moves between controls. Enter or Space activates the focused one. Arrow keys move within a list.

| Key | Action |
| --- | --- |
| Left / Right, A / D | Aim. Shift is a fine step. |
| Up / Down, W / S | Nudge power. |
| Space | Hold to charge. Release keeps the power. |
| Enter | Putt. On the hole card, next hole. |
| R | Retry the hole. |
| Z | Zoom in the window and full screen, from 1.5× to 3× with `+` / `-` or the wheel. |
| T | Terrain view. |
| M | Mute or unmute. |
| P | Pause. |
| Esc | Leave zoom, then the top overlay, then the surface. In practice, the last Esc leaves practice. |
| ? or F1 | Help for this screen. |
| F | Cycle panel, window, full screen. |

## Settings

- Animations is on until you turn it off. Off, like reduced motion, skips the course intro, hole-to-hole transitions, and menu pops.
- Weather is on until you turn it off. Off keeps every hole clear, including the penguins.
- Mute starts on. The HUD shows Muted while sound is off.
- Shake starts on. The row turns screen shake off.
- Add to app launcher is off until you turn it on. On writes `omaputt.desktop` and the plugin icon. Off deletes that desktop file only when it is still marked `X-OmaPutt-Managed=true`, and an icon only when the saved checksum still matches.

## Files

| Path | What it is |
| --- | --- |
| `~/.local/state/omarchy/omaputt/settings.json` | Mute, screen shake, weather, animations, Add to app launcher, last course. Schema version 1. Starts muted, launcher off, shake, weather, and animations on. |
| `~/.local/state/omarchy/omaputt/scores.json` | Best total per course and best per hole. Schema version 2. A version 1 file still loads and is saved as version 2. Practice rounds are not stored. |
| `~/.local/state/omarchy/omaputt/courses/` | Custom courses, one file per generated id. |
| `~/.local/state/omarchy/omaputt/index.json` | Checksums for courses this plugin wrote. A file without a matching checksum is left in place. |
| `~/.local/state/omarchy/omaputt/export/` | Courses you exported. |
| `~/.local/state/omarchy/omaputt/inbox/` | Your drop folder. Read only. |
| `~/.local/state/omarchy/omaputt/launcher.json` | Paths and SHA-256 checksums of icon files this plugin installed. Removal deletes an icon only when both still match, then drops this record. |
| `~/.local/share/applications/omaputt.desktop` | App launcher entry. Written only while Add to app launcher is on, and only if that file is missing or already marked `X-OmaPutt-Managed=true`. |
| `~/.local/share/icons/hicolor/256x256/apps/omaputt.png` | Plugin logo, or `omaputt-plugin.png` when `omaputt.png` is already in use. |
| `~/.local/share/icons/hicolor/scalable/apps/omaputt.svg` | Same icon as an SVG, under the same name. |

The state directory is created mode 0700. Files are 0600. A corrupt or oversized save is ignored and left on disk. Nothing is deleted unless you delete a custom course in the game, and then only when the checksum still matches, or you turn off Add to app launcher, which removes only the marked launcher file and recorded icons.

There is no hotkey written into Hyprland. Bind a key yourself if you want one, for example to `omarchy-shell io.github.07dcolem.omaputt open-panel`.

## License

[MIT](LICENSE). Copyright (c) 2026 Dylan Coleman.
