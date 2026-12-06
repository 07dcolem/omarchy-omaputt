.pragma library

var useHook = false
var present = {}
var launches = []
var signals = 0

function textFor(path) {
  if (!useHook) return null
  return present[String(path)] ? "ok" : ""
}

function setPresent(path, on) {
  useHook = true
  present[String(path)] = !!on
}

function clearHook() {
  useHook = true
  present = {}
  launches = []
  signals = 0
}

function noteLaunch(argv) {
  var row = []
  var parts = argv || []
  for (var i = 0; i < parts.length; i++) row.push(String(parts[i]))
  launches.push(row)
}

function noteSignal() {
  signals += 1
}

function resetLog() {
  launches = []
  signals = 0
}

function launchCount() { return launches.length }
function launchAt(i) { return launches[i] || [] }
function signalCount() { return signals }
