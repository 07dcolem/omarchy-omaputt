// Load a QML ".pragma library" file under node.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

export function loadLib(rel) {
  const file = path.isAbsolute(rel) ? rel : path.join(root, rel)
  let src = fs.readFileSync(file, "utf8")
  src = src.replace(/^\.pragma library\r?\n/m, "")
  const module = { exports: {} }
  new Function("module", src)(module)
  return module.exports
}
