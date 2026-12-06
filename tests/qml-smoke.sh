#!/usr/bin/env bash
# Offscreen QML: one putt, a full hole, and the helper queue. Skips only
# when GameView.qml is absent.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
GV="$ROOT/GameView.qml"
if [[ ! -f "$GV" ]]; then
  echo "SKIP smoke: GameView.qml missing"
  exit 0
fi
export QT_QPA_PLATFORM=offscreen
export QT_FORCE_STDERR_LOGGING=1
fail=0

run_one() {
  local name=$1
  shift
  local log="/tmp/omaputt-${name}.log"
  if "$@" >"$log" 2>&1; then
    if grep -q "Cannot assign" "$log"; then
      echo "FAIL $name assigned a missing property"
      cat "$log"
      fail=1
      return
    fi
    if grep -q "Cannot set activeFocusOnTab" "$log"; then
      echo "FAIL $name set activeFocusOnTab on the focused item"
      cat "$log"
      fail=1
      return
    fi
    echo "PASS $name"
  else
    echo "FAIL $name"
    cat "$log"
    fail=1
  fi
}

run_one smoke qml6 "$ROOT/tests/qml/Smoke.qml" -- "$GV"
run_one play qml6 "$ROOT/tests/qml/PlayHole.qml" -- "$GV"
run_one menu-stress qml6 "$ROOT/tests/qml/MenuStress.qml" -- "$GV"
run_one intro qml6 "$ROOT/tests/qml/Intro.qml" -- "$GV"
run_one zoom qml6 "$ROOT/tests/qml/Zoom.qml" -- "$GV"
run_one menus qml6 "$ROOT/tests/qml/Menus.qml" -- "$GV"
run_one picker qml6 "$ROOT/tests/qml/Picker.qml" -- "$GV"
run_one editor qml6 "$ROOT/tests/qml/Editor.qml" -- "$GV"
run_one sound env \
  QML_IMPORT_PATH="$ROOT/tests/stubs${QML_IMPORT_PATH:+:$QML_IMPORT_PATH}" \
  QML2_IMPORT_PATH="$ROOT/tests/stubs${QML2_IMPORT_PATH:+:$QML2_IMPORT_PATH}" \
  qml6 "$ROOT/tests/qml/Sound.qml" -- "$ROOT/SfxProc.qml" "$ROOT/Service.qml" "$GV"
run_one jobs env \
  QML_IMPORT_PATH="$ROOT/tests/stubs${QML_IMPORT_PATH:+:$QML_IMPORT_PATH}" \
  QML2_IMPORT_PATH="$ROOT/tests/stubs${QML2_IMPORT_PATH:+:$QML2_IMPORT_PATH}" \
  qml6 "$ROOT/tests/qml/Jobs.qml" -- "$ROOT/Service.qml"
if ! grep -q "omaputt-stub-process" /tmp/omaputt-jobs.log; then
  echo "FAIL jobs stub did not run"
  fail=1
fi
if [[ "$fail" -eq 0 ]]; then
  printf 'PASS\n' > /tmp/omaputt-smoke-result
else
  printf 'FAIL\n' > /tmp/omaputt-smoke-result
fi
exit "$fail"
