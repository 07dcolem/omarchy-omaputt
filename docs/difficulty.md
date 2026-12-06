# Difficulty

Hyprlinks is the first built-in course. The Tiling Links and Dotfile Dunes are the other two.

Best strokes is the max of a calm solve and a seeded-wind solve. Hole-in-one, green, and hazard percentages are 2000 seeded tee shots.

| course | hole | name | par | best strokes | hole-in-one % | green % | hazard % |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Hyprlinks | 1 | Open Green | 2 | 2 | 0.4% | 100.0% | 0.0% |
| Hyprlinks | 2 | Sidehill | 3 | 2 | 0.4% | 95.3% | 0.0% |
| Hyprlinks | 3 | Dogleg Left | 3 | 3 | 0.0% | 100.0% | 0.0% |
| Hyprlinks | 4 | The Shelf | 3 | 3 | 0.0% | 86.8% | 0.0% |
| Hyprlinks | 5 | Causeway | 3 | 2 | 0.1% | 58.3% | 41.7% |
| Hyprlinks | 6 | The Crown | 3 | 3 | 0.1% | 100.0% | 0.0% |
| Hyprlinks | 7 | Switchback | 4 | 3 | 0.0% | 100.0% | 0.0% |
| Hyprlinks | 8 | Basin | 2 | 2 | 0.1% | 100.0% | 0.0% |
| Hyprlinks | 9 | Last Light | 4 | 4 | 0.0% | 87.2% | 0.0% |
| The Tiling Links | 1 | Split Pane | 3 | 2 | 0.4% | 56.2% | 0.0% |
| The Tiling Links | 2 | Stacked | 4 | 3 | 0.0% | 0.2% | 0.0% |
| The Tiling Links | 3 | Master | 4 | 3 | 0.0% | 0.3% | 0.0% |
| The Tiling Links | 4 | Gaps | 3 | 2 | 0.1% | 7.1% | 23.3% |
| The Tiling Links | 5 | Four Tiles | 4 | 3 | 0.0% | 0.0% | 0.0% |
| The Tiling Links | 6 | Title Bars | 4 | 4 | 0.0% | 1.3% | 0.0% |
| The Tiling Links | 7 | Floating | 4 | 4 | 0.0% | 0.3% | 24.8% |
| The Tiling Links | 8 | Nested | 3 | 2 | 0.0% | 1.7% | 0.0% |
| The Tiling Links | 9 | Workspace | 4 | 3 | 0.0% | 0.1% | 0.0% |
| Dotfile Dunes | 1 | Shebang | 3 | 2 | 0.3% | 40.3% | 4.3% |
| Dotfile Dunes | 2 | Indent | 3 | 2 | 0.0% | 0.0% | 17.0% |
| Dotfile Dunes | 3 | Comment | 4 | 2 | 0.0% | 0.9% | 8.2% |
| Dotfile Dunes | 4 | Export | 4 | 3 | 0.0% | 0.1% | 23.4% |
| Dotfile Dunes | 5 | Alias | 4 | 3 | 0.0% | 0.0% | 4.3% |
| Dotfile Dunes | 6 | Umask | 4 | 4 | 0.0% | 0.0% | 10.2% |
| Dotfile Dunes | 7 | Source | 5 | 4 | 0.0% | 0.0% | 15.0% |
| Dotfile Dunes | 8 | Path | 5 | 5 | 0.0% | 0.0% | 7.8% |
| Dotfile Dunes | 9 | Profile | 5 | 4 | 0.0% | 0.0% | 15.4% |
## Weather

Same seeded wind as the table above, with each condition forced. Best strokes is a solve within par+3. Green and hazard deltas are 160 tee shots against that clear wind. Fog and raining penguins use clear-day physics, so those deltas are zero. Rain multiplies rolling friction by 1.04. Storm gusts within ±10% of the seeded speed, capped at 14 mph. Gusty raises the base to min(14, speed × 1.05 + 0.5) and then uses the same gust.

| condition | solved | mean best Δ | mean green Δ | mean hazard Δ |
| --- | --- | --- | --- | --- |
| rain | 27/27 | -0.07 | -0.1 pp | -0.3 pp |
| storm | 27/27 | -0.04 | -0.0 pp | -0.3 pp |
| gusty | 27/27 | +0.04 | +0.1 pp | +0.0 pp |
| fog | 27/27 | 0.00 | 0.0 pp | 0.0 pp |
| raining penguins | 27/27 | 0.00 | 0.0 pp | 0.0 pp |
