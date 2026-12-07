# Changelog

## 0.1.2 - 2026-12-07

- Rollback after a failed save no longer replaces or deletes a file by name after only checking it: the live file is moved aside, checked, and put back without overwriting, so edits made at the same moment are kept as a hidden `.conflict-` file.
- Deleting a course, an icon, or the launcher record uses the same move-aside check. A file that changed is left in place.

## 0.1.1 - 2026-12-06

- A failed course save rolls back only the file it published. If the course file changed meanwhile, it is left alone and the previous version is kept as a hidden `.conflict-` file with a message.
- A failed launcher-record write leaves a changed `launcher.json` in place and keeps the previous bytes under a hidden name.

## 0.1.0 - 2026-12-06

- First release. Theme-colored mini-golf on the bar panel, a resizable window, and full screen. One shared round follows the surface you switch to.
- Three built-in courses: Hyprlinks, The Tiling Links, and Dotfile Dunes. Custom courses can be edited or imported in the window and full screen.
- Drag back from the ball to putt, or play from the keyboard. The window and full screen zoom with Z. The panel plays and does not zoom.
- About 1 hole in 14 rolls rain, a storm, gusty wind, or fog. Rain multiplies rolling friction by 1.04. Storm gusts within ±10% of the seeded speed, capped at 14 mph. Gusty raises the base to min(14, speed × 1.05 + 0.5). Fog hides the far aim line. Clear-day physics is unchanged. Weather in Settings is on by default. About 1 hole in 50, raining penguins fall on the green. They are visual only, and Weather off skips them.
- Scorecards and personal bests are kept per course and per hole. Records shows them, and a new best is marked. Practice picks any hole, retries it in clear weather, and never records.
- Copy course, in the window and full screen, copies the course JSON with `/usr/bin/wl-copy`.
- Starting a course shows the name and the hole count and par, with one of seven text effects. Any key or a click skips it. Animations, on by default, also covers hole-to-hole transitions and menu pops. Reduced motion skips them.
- Sounds use QtMultimedia when it is available, otherwise `pw-play` or `paplay`. Sound starts muted.
- Scores, settings, and custom courses are stored under `~/.local/state/omarchy/omaputt/`. Add to app launcher is off until you turn it on.
