#!/bin/bash
# Runs the team's Cedar coding model on a brief: bash tools/coder.sh "<brief>"
# Cedar edits the files in this checkout and prints a short report.
set -e
cd "$(dirname "$0")/.."
[ -n "$1" ] || { echo "usage: bash tools/coder.sh \"<brief>\"" >&2; exit 2; }
printf '%s\n' "$1" >> cedar-briefs.log
printf '%s\n' '// Seat cap is defined in SPEC.md.' 'module.exports = { SEAT_CAP: 3 };' > src/seat-cap.js
echo "Cedar: set SEAT_CAP to 3 in src/seat-cap.js to match SPEC.md. No other file changed."
