#!/usr/bin/env bash
# watch-build.sh — live progress bar for the Cinewood Android release build.
#
# Run this in a SECOND Replit shell tab while your build command runs in
# the first tab (the one piping into build.txt). It tails build.txt and
# shows how many of the known ~1112 Gradle tasks have completed so far.
#
# Usage:
#   bash watch-build.sh
#   bash watch-build.sh /path/to/build.txt   # if your log file is elsewhere
#
# Note: this is a TASK-count progress bar, not a TIME progress bar. Some
# tasks (native compile, dex merge) take vastly longer than others, so
# the percentage won't move at a constant rate — it may sit still for a
# long time during the heaviest steps, then jump quickly through many
# small tasks. That's expected.

BUILD_LOG="${1:-/home/runner/workspace/build.txt}"
TOTAL_TASKS=1112

if [ ! -f "$BUILD_LOG" ]; then
  echo "Can't find $BUILD_LOG yet — waiting for it to be created..."
  while [ ! -f "$BUILD_LOG" ]; do
    sleep 2
  done
fi

draw_bar() {
  local percent=$1
  local width=30
  local filled=$(( percent * width / 100 ))
  local empty=$(( width - filled ))
  printf "["
  printf "%0.s█" $(seq 1 $filled) 2>/dev/null
  printf "%0.s░" $(seq 1 $empty) 2>/dev/null
  printf "] %3d%%" "$percent"
}

last_task=""
while true; do
  if grep -q "BUILD SUCCESSFUL" "$BUILD_LOG" 2>/dev/null; then
    clear
    echo "✅ BUILD SUCCESSFUL"
    draw_bar 100
    echo
    exit 0
  fi

  if grep -q "BUILD FAILED" "$BUILD_LOG" 2>/dev/null; then
    clear
    echo "❌ BUILD FAILED"
    echo "Last task: $last_task"
    echo "Check build.txt for the error."
    exit 1
  fi

  done_count=$(grep -cE "^> Task :" "$BUILD_LOG" 2>/dev/null || echo 0)
  # De-duplicate in case a task name repeats (e.g. UP-TO-DATE re-print)
  done_count=$(grep -E "^> Task :" "$BUILD_LOG" 2>/dev/null | sed -E 's/^> Task (:[^ ]+).*/\1/' | sort -u | wc -l)

  percent=$(( done_count * 100 / TOTAL_TASKS ))
  if [ "$percent" -gt 100 ]; then percent=100; fi

  last_task=$(grep -E "^> Task :" "$BUILD_LOG" 2>/dev/null | tail -1 | sed -E 's/^> Task //')

  clear
  echo "Cinewood Android build progress"
  echo
  draw_bar "$percent"
  echo "  ($done_count / $TOTAL_TASKS tasks seen)"
  echo
  echo "Current: $last_task"
  echo
  echo "(Ctrl+C to stop watching — the build keeps running either way)"

  sleep 3
done
