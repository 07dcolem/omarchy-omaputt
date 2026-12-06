# Changelog

## 0.1.0

- First release. Play from the bar panel, a resizable window, or full screen. One shared round follows the surface you switch to.
- Three built-in courses: Hyprlinks, The Tiling Links, and Dotfile Dunes. Hyprlinks ports the nine holes of the earlier Zephyr Greens prototype.
- Window and full screen include the course editor, clipboard import, and an inbox folder. The panel can play any course and does not edit.
- Course colors come from the active Omarchy theme. Sounds are generated offline and start muted.
- Scores, settings, and custom courses are stored under `~/.local/state/omarchy/omaputt/`.
- Settings includes Add to app launcher, off by default. Turning it on writes `omaputt.desktop` and the plugin icon. Turning it off, or `helpers/state.py launcher-remove`, deletes only those files.
- The course list shows the OmaPutt mark in the theme accent, with the ball in the theme's ball color, and the word OmaPutt under the mark.
- Course, pause, settings, import, scorecard, and help lists scroll so the focused row stays on the card. New course, Edit a copy, and Settings stay pinned under the course list.
- Tab, Shift+Tab, and Return move through the editor fields. Esc leaves a field for the map. P pauses. Esc closes the top overlay, then the surface.
- The aim direction shows before you charge. Slope shading and the terrain view show height. The hole card shows strokes, par, and the score word. The HUD shows Muted.
- A new course is not written until Save. Import asks before it would otherwise keep unsaved editor work, and it never writes that course by itself. Save says Saved. Out-of-range par and heights are rejected.
- Theme green, and the other hue roles, load from the theme file at startup and again on each theme change.
- Sound prefers QtMultimedia. When that module is missing, the bundled sounds play through `pw-play`, or `paplay` if `pw-play` is missing. The round still starts muted. If none of those players exist, the HUD says sound is unavailable.
- Add to app launcher refreshes the user icon cache when a hicolor index is present, on install and on removal. Turning it off drops the saved icon records.
- The course picker offers Edit a copy before a round is loaded. It copies the highlighted course, or the last course when nothing is highlighted. The panel still cannot edit.
- The bar panel sizes to the current hole, so the field meets the side edges. A wide hole shortens the panel instead of leaving side gaps. With no hole loaded, the panel stays a compact card.
- The window and full screen can zoom the playfield with Z or the Zoom button. The view follows the pointer, and follows the ball when the pointer is still. The panel does not zoom. Esc leaves zoom before it closes an overlay or the surface.
- Zoomed play shows stronger slope shading, contour lines, and downhill marks, plus wind drifting across the green and a larger wind arrow at the edge of the view.
- Each hole can roll weather for the round. Most holes stay clear. Rain shortens the roll a little, storms add gusts, gusty wind runs stronger, and fog hides the far aim line. Settings includes Weather, on by default. Off keeps every hole clear. The HUD names the condition next to the wind. Rarely, something stranger falls on the green.
- Raining penguins are bigger and more lively. When sound is on, a quiet honk plays now and then.
- Hole changes play a short desktop-style transition, and menus and cards pop open and closed the same way. Settings includes Animations, on by default. Reduced motion, or Animations off, skips both.
- The end-of-round scorecard lists each hole's strokes, par, and plus or minus, and the round against the course par. A new best is marked on the total and on any hole that beat its best.
- Records, from the course list, the pause menu, and settings, shows each course's best total and each hole's best. `scores.json` is schema version 2. A version 1 file still loads and is saved as version 2.
- Copy course, in the window and full screen, copies the course JSON to the clipboard. Practice plays one hole again in clear weather, labeled in the HUD, and does not record a score or a best. Esc leaves practice.
- A hole in one, an eagle or better, and a new best round show a short banner. Confetti and a sound play unless reduced motion or mute says otherwise. The hole card stays usable. Practice can celebrate a hole, and it does not claim a personal best.
- The hole card says "1 stroke" for one putt and "strokes" otherwise. Celebration bits stay in the banner, behind the buttons. Penguins are black and white with an orange beak and feet, outlined so they stay visible on the green.
- A sunk hole or a finished course always shows a menu. Esc on the end-of-course card opens the main menu instead of leaving the last hole with no input; the hole card and main menu cannot be dismissed while they are the only way forward, and a guard in the game tick restores them if any path clears the overlay.
- Starting a course or a practice hole shows the course name, the hole count, and the par, with one of seven title effects (Decrypt, Beams, Rain, Burn, Swarm, Slide, Matrix), then fades into the hole. Any key or a click skips it. Animations off, or reduced motion, skips it.
