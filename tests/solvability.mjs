// Every builtin hole is reachable and solvable in par+3, calm and seeded wind.
import { loadLib } from "./load-lib.mjs"

const E = loadLib("js/Engine.js")
const Courses = loadLib("js/Courses.js")
const { makeSearch } = loadLib("tools/search.js")
const search = makeSearch(E)

let failed = 0
function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

const courses = Courses.builtins()
let holes = 0
for (let c = 0; c < courses.length; c++) {
  const course = courses[c]
  for (let i = 0; i < course.holes.length; i++) {
    const hole = course.holes[i]
    holes++
    const reach = E.reachable(hole)
    if (!reach) fail(course.id + " " + i + " " + hole.name + " unreachable")
    const calm = search.solveHole(hole, { angle: 0, mph: 0 }, hole.par + 3)
    const wind = E.seededWind(hole, course.windForward, E.holeWindSeed(course.id, i, 1))
    const blown = search.solveHole(hole, wind, hole.par + 3)
    if (typeof calm !== "number" || calm > hole.par + 3) {
      fail(course.id + " " + i + " calm " + calm)
    }
    if (typeof blown !== "number" || blown > hole.par + 3) {
      fail(course.id + " " + i + " wind " + blown)
    }
    console.log(course.id + " " + i + " " + hole.name + " par " + hole.par + " calm " + calm + " wind " + blown)
  }
}

if (holes !== 27) fail("expected 27 holes, got " + holes)
if (failed) {
  console.error("FAIL solvability " + failed)
  process.exit(1)
}
console.log("PASS solvability " + holes)
