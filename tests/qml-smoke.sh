#!/usr/bin/env bash
# Offscreen load of GameView. Skips only when that file is absent.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
GV="$ROOT/GameView.qml"
if [[ ! -f "$GV" ]]; then
  echo "SKIP smoke: GameView.qml missing"
  exit 0
fi
export QT_QPA_PLATFORM=offscreen
export QT_FORCE_STDERR_LOGGING=1
qml6 "$ROOT/tests/qml/Smoke.qml" -- "$GV"
code=$?
if [[ $code -eq 0 ]]; then
  printf 'PASS\n' > /tmp/omaputt-smoke-result
else
  printf 'FAIL\n' > /tmp/omaputt-smoke-result
  echo "FAIL smoke exit $code"
fi
exit "$code"
