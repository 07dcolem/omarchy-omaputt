// Shipped-tree guards: agent files, QML widgets, URLs, privilege tools, qmllint.
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { root } from "./load-lib.mjs"

const skipDir = new Set(["_ref", "node_modules", ".git", "__pycache__"])
const binaryExt = new Set([".png", ".wav", ".mp4", ".pyc", ".o", ".so", ".gz", ".zip"])
const codeExt = new Set([".js", ".mjs", ".py", ".qml", ".sh"])
let failed = 0

function fail(msg) {
  failed++
  console.error("FAIL " + msg)
}

const needle = {
  zep: "Zep" + "hyr",
  http: "http" + "://",
  https: "https" + "://",
  gfonts: "fonts." + "googleapis",
  gstatic: "fonts." + "gstatic",
  banA: "su" + "do",
  banB: "pk" + "exec",
  banC: "system" + "ctl",
  banD: "systemd" + "-run"
}
const widgetRe = /\b(TextField|TextInput|TextEdit|TextArea)\b/
const qmlFiles = []

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (let i = 0; i < entries.length; i++) {
    const ent = entries[i]
    if (skipDir.has(ent.name)) continue
    const full = path.join(dir, ent.name)
    if (ent.isSymbolicLink()) {
      if (ent.name === "AGENTS.md" || ent.name === "CLAUDE.md" || ent.name === "Panel.qml") fail("forbidden name " + full)
      if (ent.name === ".grok" || ent.name === ".claude") fail("forbidden path " + full)
      continue
    }
    if (ent.isDirectory()) {
      if (ent.name === ".grok" || ent.name === ".claude") fail("forbidden path " + full)
      walk(full)
      continue
    }
    if (ent.name === "AGENTS.md" || ent.name === "CLAUDE.md" || ent.name === "Panel.qml") fail("forbidden name " + full)
    if (ent.name.endsWith(".qml")) qmlFiles.push(full)
    if (binaryExt.has(path.extname(ent.name).toLowerCase())) continue
    if (full.includes(path.sep + "sounds" + path.sep)) continue
    let text
    try {
      text = fs.readFileSync(full, "utf8")
    } catch (e) {
      fail("unreadable " + full)
      continue
    }
    if (text.indexOf("\0") !== -1) continue
    if (ent.name !== "CHANGELOG.md" && text.indexOf(needle.zep) !== -1) fail(needle.zep + " in " + full)
    if (text.indexOf(needle.gfonts) !== -1 || text.indexOf(needle.gstatic) !== -1) fail("web font host in " + full)
    const rel = path.relative(root, full)
    const underCode = rel.startsWith("js" + path.sep) || rel.startsWith("helpers" + path.sep) || rel.startsWith("qml" + path.sep) || codeExt.has(path.extname(ent.name))
    if (underCode && (text.indexOf(needle.http) !== -1 || text.indexOf(needle.https) !== -1)) {
      fail("URL in " + rel)
    }
    if (text.indexOf(needle.banA) !== -1 || text.indexOf(needle.banB) !== -1 || text.indexOf(needle.banC) !== -1 || text.indexOf(needle.banD) !== -1) {
      fail("privilege tool in " + rel)
    }
    if (ent.name.endsWith(".qml") && widgetRe.test(text)) fail("native text control in " + rel)
    if (/\bimport\s+QtMultimedia\b/.test(text) && path.basename(full) !== "Sfx.qml")
      fail("QtMultimedia import in " + rel)
    if (ent.name.endsWith(".qml") && /\bSfx\s*\{/.test(text))
      fail("direct Sfx object in " + rel)
  }
}

walk(root)

function assertSoundCommand(rel) {
  const full = path.join(root, rel)
  const text = fs.readFileSync(full, "utf8")
  if (/sh\s+-c/.test(text) || /\bbash\b/.test(text) || /\/bin\/sh/.test(text) || /execDetached/.test(text))
    fail("shell command in " + rel)
  const lines = text.split("\n")
  for (let i = 0; i < lines.length; i++) {
    if (!/command/.test(lines[i])) continue
    if (/[+]/.test(lines[i]) || /`/.test(lines[i]))
      fail("string-built command in " + rel + ":" + (i + 1))
  }
}
assertSoundCommand("SfxProc.qml")
assertSoundCommand("Service.qml")

if (qmlFiles.length === 0) {
  console.log("no qml yet")
  if (failed) process.exit(1)
  process.exit(0)
}

const which = spawnSync("qmllint", ["--version"], { encoding: "utf8" })
if (which.error || which.status === null) {
  fail("qmllint is missing")
} else {
  for (let i = 0; i < qmlFiles.length; i++) {
    const file = qmlFiles[i]
    const run = spawnSync("qmllint", ["-I", "/usr/share/omarchy/shell", file], { encoding: "utf8" })
    const out = (run.stdout || "") + (run.stderr || "")
    if (run.status !== 0 || /error:/i.test(out)) {
      fail("qmllint " + path.relative(root, file) + "\n" + out.trim())
    } else if (/warning:/i.test(out)) {
      console.log("qmllint warning " + path.relative(root, file))
      console.log(out.trim())
    }
  }
}

if (failed) {
  console.error("FAIL static " + failed)
  process.exit(1)
}
console.log("PASS static qml " + qmlFiles.length)
