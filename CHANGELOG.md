# Changelog

## 0.1.0

- First release. Play from the bar panel, a resizable window, or full screen. One shared round follows the surface you switch to.
- Three built-in courses: Hyprlinks, The Tiling Links, and Dotfile Dunes. Hyprlinks ports the nine holes of the earlier Zephyr Greens prototype.
- Window and full screen include the course editor, clipboard import, and an inbox folder. The panel can play any course and does not edit.
- Course colors come from the active Omarchy theme. Sounds are generated offline and start muted.
- Scores, settings, and custom courses are stored under `~/.local/state/omarchy/omaputt/`.
- Settings includes Add to app launcher, off by default. Turning it on writes `omaputt.desktop` and the plugin icon. Turning it off, or `helpers/state.py launcher-remove`, deletes only those files.
- The course list shows the OmaPutt mark in the theme accent, with the ball in the theme's ball color.
