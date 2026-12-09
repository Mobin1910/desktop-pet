#!/bin/bash
# All tests. Needs Node 18+ on PATH.
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0

echo "── domain logic (tasks, NLU, reminders, governor, routine, physics)"
node test/domain.test.js || fail=1

echo
echo "── gravity body (fall, bounce, friction, walls, impact)"
node test/gravity.test.js || fail=1

echo
echo "── PNG alpha trimming vs pixel-exact ground truth"
if [ -f /tmp/ab_cases.json ]; then node test/alphaBounds.test.js || fail=1
else echo "SKIP  (fixtures absent — see test/alphaBounds.test.js header)"; fi

echo
echo "── state merge (the two-window persistence rules)"
swift test/StateMerge.test.swift 2>/dev/null || {
  swiftc -O test/StateMerge.test.swift -o /tmp/pet-statemerge && /tmp/pet-statemerge || fail=1
}

echo
echo "── swift shell typechecks"
swiftc -typecheck -target arm64-apple-macosx13.0 Sources/*.swift && echo "PASS  Sources typecheck" || fail=1

echo
[ $fail -eq 0 ] && echo "ALL TESTS PASSED" || echo "SOME TESTS FAILED"
exit $fail
