// Palette guards: fixtures, six-role fallback, and installed Omarchy themes.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { loadLib } from "./load-lib.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const themes = require(path.join(here, "fixtures", "themes.js"))
const P = loadLib("js/Palette.js")

const NEIGHBORS = ["fairway", "rough", "sand", "water"]
let failed = 0

function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

function checkPalette(label, roles) {
  const derived = P.derive(roles)
  if (!derived || !Array.isArray(derived.report)) {
    fail(label + " derive returned no report")
    return
  }
  for (let i = 0; i < derived.report.length; i++) {
    const row = derived.report[i]
    if (!row.ok) {
      fail(label + " " + row.name + " ratio " + row.ratio + " < " + row.min)
    }
  }
  for (let i = 0; i < NEIGHBORS.length; i++) {
    const name = NEIGHBORS[i]
    const d = P.dist(derived[name], derived.turf)
    if (!(d >= 0.05)) fail(label + " dist " + name + "/turf " + d)
  }
}

const names = Object.keys(themes)
for (let i = 0; i < names.length; i++) checkPalette(names[i], themes[names[i]])

const tokyo = themes["tokyo-night"] || themes[names.find((n) => themes[n].mode === "dark")] || themes[names[0]]
const six = {
  background: tokyo.background,
  foreground: tokyo.foreground,
  accent: tokyo.accent,
  muted: tokyo.muted,
  urgent: tokyo.red || tokyo.urgent,
  warning: tokyo.yellow || tokyo.warning
}
checkPalette("six-roles-only", six)

const themeRoot = "/usr/share/omarchy/themes"
let system = 0
const hex6 = /^#[0-9A-Fa-f]{6}$/
const colorLine = /^\s*([A-Za-z0-9_]+)\s*=\s*"(#[^"]*)"\s*$/
if (fs.existsSync(themeRoot)) {
  const dirs = fs.readdirSync(themeRoot)
  for (let i = 0; i < dirs.length; i++) {
    const file = path.join(themeRoot, dirs[i], "colors.toml")
    if (!fs.existsSync(file)) continue
    const roles = {}
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/)
    let bad = false
    for (let n = 0; n < lines.length; n++) {
      const m = colorLine.exec(lines[n])
      if (!m) continue
      if (!hex6.test(m[2])) {
        fail(dirs[i] + " invalid hex " + m[1])
        bad = true
        continue
      }
      roles[m[1]] = m[2]
    }
    if (bad) continue
    system++
    checkPalette("system:" + dirs[i], roles)
  }
}

if (failed) {
  console.error("FAIL palette " + failed)
  process.exit(1)
}
console.log("PASS palette themes " + (names.length + system) + " fixtures " + names.length + " system " + system)
